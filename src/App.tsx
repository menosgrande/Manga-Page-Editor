import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ArrowDownToLine, FileImage, FolderOpen, ImagePlus, Layers, MessageCircle, Redo2, Scissors, Trash2, Undo2, ZoomIn, ZoomOut, LayoutGrid, Files, X, Eye, EyeOff, Lock, Unlock, Image as ImageIcon, Bold, Italic, AlignLeft, AlignCenter, AlignRight, BringToFront, SendToBack, FlipHorizontal2, Replace, Expand, Shrink, Copy, Pencil, Type} from 'lucide-react';
import { insetPoints, pointsToPath, roundedPointsToPath, snapSplitLine } from './core/geometry';
import { snapRectEdges, snapRectMove, type SnapGuide, type SnapRect } from './core/snap';
import { buildPanelTopology, mergeTopologyEdge, moveTopologyBoundary, panelNeighbors, splitPanelTopology, topologyToPanels, validatePanelTopology } from './core/topology';
import { clampPanelArea, fitPanelsToArea, panelsBounds } from './core/panel-area';
import { bubbleDoubleFramePath, bubbleOutlinePath, defaultTailMetrics, effectiveTailLength, maxTailLength, tailPointForLength, tailTip, tailBasePoint, tailBaseOffsetForPoint, orbitTailPoint, tailOrbitStateFor, tailOrbitBoundary, type TailOrbitState, thoughtTailCircles, shoutRadii, preserveTailLengths, DEFAULT_BLUNTNESS, DEFAULT_TAIL_BLUNTNESS } from './core/bubbles';
import { ANTIQUE_FONT, fontFaceCssForSvg, glyphFontFamily } from './core/fonts';
import { FontPicker } from './FontPicker';
import { canMoveInGroup, effectiveZ, groupLayerEntries, layerEntries, layerPanelId, movedZInGroup, reorderedZInGroup } from './core/layers';
import { assetUsageCounts, assetsForSave, DEFAULT_PANEL_BORDER, normalizeProject, normalizeProjectWithReport, replaceImageAsset, splitPanelImagePlacements, unusedAssets } from './core/project';
import { fitBubbleToText, bubbleTextBox, requiredBubbleExtent, layoutBubbleText, stripRubyNotation } from './core/text-layout';
import { anchoredBubblePosition, centerBubbleInPanel, placeBubbleInPanel, repositionBubblesInPanel, snapBubbleToPanelEdges } from './core/bubble-layout';
import { bubbleDialogueAdvice, panelDialogueLoad, suggestPanelAllocations } from './core/dialogue-layout';
import { PAGE_PRESETS, PAGE_SIZE_MAX, PAGE_SIZE_MIN, resizePageContents } from './core/page';
import { alignSprite, applyFocal, clampPan, deriveFocal, containFit, coverFit, coversBounds, groundedPlacement, handlePositions, panelBounds, panelDisplayBounds, panelDisplayPolygon, pointInPlacement, remapImagesForPanelChange, remapImageToBounds, scaleFromHandle, placementForAsset, resolveImagePlacementTarget, zoomAtPoint, type HandleId, type SpritePosition } from './core/image-placement';
import { clearAutosave, deleteAutosaveHistoryEntry, listAutosaveHistory, listAutosaveSlots, loadAutosave, saveAutosave, saveAutosaveHistory, type AutosaveHistoryEntry, type AutosaveRecord, type AutosaveSlotInfo } from './core/autosave';
import { blobToDataUrl, EXTERNAL_API_VERSION, EXTERNAL_METHODS, externalError, externalSuccess, parseAllowedExternalOrigins, isExternalOriginAllowed, parseExportPngParams, parseExternalRequest, parseLoadProjectParams, parseUrlProjectParams } from './core/external-api';
import { PAGE_H, PAGE_W, uid, type Bubble, type EffectItem, type ImageAsset, type ImageItem, type PageData, type Panel, type PanelArea, type PanelBorderSettings, type PanelTopology, type Point, type Project } from './core/types';
import { effectLines, EFFECT_LABELS } from './core/effects';
import { createBlankPage, duplicatePage } from './core/pages';
import { createZip, type ZipEntry } from './core/zip';
import { checkExportCanvasSize, isNonEmptyBlob } from './core/export-guard';
import { BORDER_WIDTH_MAX, clampBorderWidth, dividerWidths, outerFrameRect } from './core/border';
import { createPsd } from './core/psd';
import { applyPresetToPage, PANEL_PRESETS, presetPanels, readingOrderPanels, suggestPresetImageAssignments, type PanelPreset } from './core/presets';

const initialPanel: Panel = { id: 'panel-root', points: [{x:0,y:0},{x:PAGE_W,y:0},{x:PAGE_W,y:PAGE_H},{x:0,y:PAGE_H}], strokeWidth: 5 };
type Tool = 'select'|'split'|'image'|'bubble'|'text';
// Internal material drags carry only the asset id; the live drop target
// lives in state because dataTransfer payloads are unreadable until drop.
const ASSET_DRAG_MIME = 'application/x-manga-asset-id';
const BUBBLE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><path d="M14 3c6 0 11 4.2 11 9.4S20 21.8 14 21.8c-1.2 0-2.4-.2-3.5-.5L5 25l1.2-4.6C4 18.6 3 15.7 3 12.4 3 7.2 8 3 14 3z" fill="white" stroke="#17191d" stroke-width="1.6"/></svg>')}") 6 6, crosshair`;
type HistoryEntry = { kind:'page'; pageId:string; page:PageData } | { kind:'structure'; pages:PageData[]; currentPageId:string };
const initialPage: PageData = { id:'page-1', page:{width:PAGE_W,height:PAGE_H,background:'#ffffff',panelBorder:{...DEFAULT_PANEL_BORDER,gutter:16,fill:'#ffffff'}}, panels:[initialPanel], images:[], bubbles:[], topology:buildPanelTopology([initialPanel],{width:PAGE_W,height:PAGE_H}).topology };

const DIVIDER_SELECTED_NOTICE='仕切り線を選択中：ドラッグで幅を調整／Deleteキーか「この線を消す」で削除';
const SPLIT_COLORS:[string,string][]=[['#ffffff','白'],['#000000','黒'],['#808080','グレー'],['#d84e55','赤'],['#3fa7ff','青'],['#3fbf72','緑'],['#ffd23f','黄'],['#ff8c42','橙']];
// Light frame colors (the white default) disappear on the transparent
// checkerboard and on white page backgrounds. The editor draws a dark
// halo under light frames so the layout stays readable; the halo is
// editor-only and never reaches PNG export.
function isLightColor(color:string){
  const m=/^#([0-9a-f]{6})$/i.exec(color.trim());
  if(!m)return false;
  const n=parseInt(m[1],16);
  const lum=(0.2126*((n>>16)&255)+0.7152*((n>>8)&255)+0.0722*(n&255))/255;
  return lum>0.72;
}

// Bubble catalog, arranged like a hand-drawn material sheet: a curated set
// of shapes with varied tail directions and sizes, each outline slightly
// wobbled. `size` is only the shape's aspect reference (and the preview
// geometry): a placed bubble starts at the size its placeholder text
// needs, then tracks the text amount as it is edited, so it does not land
// on faces at catalog size. `fontSize` carries the loud/quiet difference
// between 大/小 variants now that placement size comes from the text.
type BubbleCatalogItem = {
  name: string; kind: Bubble['kind']; group: string;
  size: [number, number];
  /** Tail direction (not normalized), or null for a tailless bubble. */
  tail: [number, number] | null; tailLength: number;
  vertical?: boolean; fontSize?: number; preset?: Partial<Bubble>;
};
const BUBBLE_CATALOG: BubbleCatalogItem[] = [
  {name:'丸',group:'基本',kind:'oval',size:[175,255],tail:[-0.55,0.84],tailLength:13,preset:{wobble:0.9,wobbleSeed:1.2,tailWidth:12,tailCurve:0.3}},
  {name:'丸・右下',group:'基本',kind:'oval',size:[190,230],tail:[0.62,0.78],tailLength:13,preset:{wobble:0.9,wobbleSeed:3.4,tailWidth:12,tailCurve:-0.3}},
  {name:'四角',group:'基本',kind:'rect',size:[170,250],tail:[1,0.28],tailLength:13,preset:{wobble:0.55,wobbleSeed:2.1,tailWidth:12}},
  {name:'角丸',group:'基本',kind:'rounded',size:[270,150],tail:[0.28,1],tailLength:13,vertical:false,preset:{wobble:0.7,wobbleSeed:4.6,tailWidth:12,tailCurve:0.25}},
  {name:'六角',group:'基本',kind:'hex',size:[350,175],tail:[0,1],tailLength:13,vertical:false,preset:{wobble:0.65,wobbleSeed:0.7,tailWidth:12}},
  {name:'タグ',group:'特殊',kind:'tag',size:[165,250],tail:[1,0.38],tailLength:13,preset:{wobble:0.65,wobbleSeed:5.3,tailWidth:12}},
  {name:'丸・とげなし',group:'特殊',kind:'oval',size:[175,250],tail:null,tailLength:0,preset:{wobble:0.9,wobbleSeed:2.8,tailHidden:true}},
  {name:'四角・とげなし',group:'特殊',kind:'rect',size:[175,250],tail:null,tailLength:0,preset:{wobble:0.5,wobbleSeed:1.6,tailHidden:true}},
  {name:'ささやき',group:'特殊',kind:'oval',size:[175,245],tail:[-0.5,0.87],tailLength:13,fontSize:19,preset:{wobble:0.85,wobbleSeed:6.1,tailWidth:12,strokeStyle:'dotted'}},
  {name:'震え声',group:'特殊',kind:'oval',size:[175,245],tail:[-0.5,0.87],tailLength:13,fontSize:20,preset:{wobble:0.7,wobbleSeed:7.3,tailWidth:12,strokeStyle:'wavy'}},
  {name:'二重線',group:'特殊',kind:'oval',size:[170,250],tail:[-0.5,0.87],tailLength:13,preset:{wobble:0.85,wobbleSeed:0.4,doubleFrame:true,tailWidth:12}},
  {name:'心の声・丸',group:'特殊',kind:'oval',size:[185,185],tail:[0.72,0.7],tailLength:96,fontSize:20,preset:{wobble:0.8,wobbleSeed:5.8,thoughtTail:true}},
  {name:'雲・小',group:'雲・叫び',kind:'cloud',size:[215,165],tail:[-0.35,1],tailLength:24,fontSize:20,preset:{wobble:0.45,wobbleSeed:3.9,cloudBumps:7,tailWidth:12}},
  {name:'雲・大',group:'雲・叫び',kind:'cloud',size:[370,205],tail:[0.3,1],tailLength:13,vertical:false,fontSize:25,preset:{wobble:0.45,wobbleSeed:1.9,cloudBumps:11,tailWidth:12}},
  {name:'心の声',group:'雲・叫び',kind:'cloud',size:[215,200],tail:[-0.62,0.78],tailLength:108,fontSize:20,preset:{wobble:0.45,wobbleSeed:4.2,cloudBumps:10,thoughtTail:true}},
  {name:'叫び・大',group:'雲・叫び',kind:'shout',size:[370,255],tail:[0.45,0.89],tailLength:13,vertical:false,fontSize:28,preset:{wobble:0.55,wobbleSeed:2.4,shoutSpikes:17,shoutOuter:1,shoutInner:0.68,tailWidth:12}},
  {name:'叫び・小',group:'雲・叫び',kind:'shout',size:[215,185],tail:[-0.5,0.86],tailLength:13,fontSize:20,preset:{wobble:0.55,wobbleSeed:0.9,shoutSpikes:13,shoutOuter:1,shoutInner:0.74,tailWidth:12}},
  {name:'叫び・縦',group:'雲・叫び',kind:'shout',size:[185,260],tail:[0.85,0.53],tailLength:13,fontSize:24,preset:{wobble:0.55,wobbleSeed:3.1,shoutSpikes:15,shoutOuter:1,shoutInner:0.72,tailWidth:12}},
];

function catalogTailTip(cx:number,cy:number,width:number,height:number,tail:[number,number],length:number):Point{
  const distance=Math.hypot(tail[0],tail[1])||1;
  const ux=tail[0]/distance,uy=tail[1]/distance;
  const rx=width/2,ry=height/2;
  const radius=1/Math.sqrt((ux*ux)/(rx*rx)+(uy*uy)/(ry*ry));
  return {x:cx+ux*(radius+length),y:cy+uy*(radius+length)};
}

const PLACEHOLDER_TEXT='文字を入力';
const DEFAULT_FONT_SIZE=22;
const DEFAULT_LINE_SPACING=1.25;
function bubbleFromCatalog(item:BubbleCatalogItem,p:Point,panelId:string|null,baseFontSize=DEFAULT_FONT_SIZE):Bubble{
  // One standard type size per page (Postext-style): catalog variants
  // keep only their relative scale (whisper smaller, shout larger) on
  // top of the size the page already uses.
  const fontSize=Math.max(10,Math.round(baseFontSize*((item.fontSize??DEFAULT_FONT_SIZE)/DEFAULT_FONT_SIZE)));
  const vertical=item.vertical??true;
  // Start at the size the placeholder text needs (keeping the catalog
  // shape's aspect), never larger than the catalog size: a fresh bubble
  // should cover as little of the art as possible, then grow or shrink
  // with the dialogue as it is typed.
  const fitted=fitBubbleToText({text:PLACEHOLDER_TEXT,fontSize,vertical,lineSpacing:DEFAULT_LINE_SPACING,currentWidth:item.size[0],currentHeight:item.size[1],kind:item.kind});
  const width=Math.min(item.size[0],fitted.width);
  const height=Math.min(item.size[1],fitted.height);
  const tailScale=Math.max(0.55,Math.min(1,width/item.size[0]));
  const tip=item.tail?catalogTailTip(p.x,p.y,width,height,item.tail,item.tailLength*tailScale):{x:p.x,y:p.y+height/2+40};
  return {
    id:uid(),x:p.x-width/2,y:p.y-height/2,width,height,
    tailX:tip.x,tailY:tip.y,text:PLACEHOLDER_TEXT,fontSize,
    vertical,kind:item.kind,panelId,
    // Color-page defaults: slightly translucent white, a fine 2px
    // outline, no shadow — the bubble sits in the art instead of on it.
    fill:'#ffffff',fillOpacity:0.9,strokeColor:'#17191d',strokeWidth:2,textColor:'#111111',
    fontFamily:ANTIQUE_FONT,lineSpacing:DEFAULT_LINE_SPACING,...item.preset,
  };
}

// Frameless dialogue (枠なし縦書き): large vertical text straight on the
// art with a thick white halo, the doujin style where the halo merges
// between glyphs and columns. The box starts tall enough for a full
// column; typing grows it by columns (see fitBubbleForText).
function textOnlyBubble(p:Point,panelId:string|null):Bubble{
  const fontSize=32;
  return {
    id:uid(),x:p.x-34,y:p.y-170,width:68,height:340,
    tailX:p.x,tailY:p.y+180,text:'文字',fontSize,vertical:true,kind:'oval',
    fill:'none',strokeWidth:0,tailHidden:true,panelId,bold:true,
    fontFamily:ANTIQUE_FONT,lineSpacing:DEFAULT_LINE_SPACING,
    textStrokeColor:'#ffffff',textStrokeWidth:Math.round(fontSize*0.22),
  };
}

// Page title: horizontal frameless text centered in the title band at
// the top of the page (the タイトル＋2×2 preset's frameless strip when
// present, otherwise the top-center of the page), sized from the page
// width so it reads as a title next to 22px dialogue, not as a caption.
function titleBubble(pageSize:{width:number;height:number},band:{left:number;top:number;width:number;height:number}|null,panelId:string|null):Bubble{
  const fontSize=Math.max(28,Math.round(pageSize.width*0.062));
  const width=Math.round(pageSize.width*0.84);
  const height=Math.round(fontSize*1.9);
  const cx=band?band.left+band.width/2:pageSize.width/2;
  const cy=band?band.top+band.height/2:pageSize.height*0.065;
  return {
    id:uid(),x:cx-width/2,y:cy-height/2,width,height,
    tailX:cx,tailY:cy+height/2+40,text:'タイトル',fontSize,vertical:false,kind:'oval',
    fill:'none',strokeWidth:0,tailHidden:true,panelId,bold:true,
    fontFamily:ANTIQUE_FONT,lineSpacing:1.15,
    textStrokeColor:'#ffffff',textStrokeWidth:Math.round(fontSize*0.12),
  };
}

// Preview geometry for one catalog item: the placed shape scaled to fit
// its cell, with a viewBox that also covers the tail and frame overflow.
function catalogPreview(item:BubbleCatalogItem):{bubble:Bubble;viewBox:string;textSize:number}{
  // Area-normalized scale: wide shapes (hex, large cloud/shout) used to
  // shrink to a sliver next to tall ovals when both were fit to the same
  // box. Scaling to a common area (clamped to the cell) keeps every
  // shape at a comparable visual weight in the table.
  const maxWidth=88,maxHeight=80;
  const scale=Math.min(Math.sqrt(5000/(item.size[0]*item.size[1])),maxWidth/item.size[0],maxHeight/item.size[1]);
  const width=item.size[0]*scale,height=item.size[1]*scale;
  const tip=item.tail?catalogTailTip(width/2,height/2,width,height,item.tail,item.tailLength*scale):{x:width/2,y:height/2};
  const bubble:Bubble={
    id:'preview',x:0,y:0,width,height,tailX:tip.x,tailY:tip.y,
    text:'',fontSize:20,vertical:false,kind:item.kind,...item.preset,
    tailWidth:(item.preset?.tailWidth??12)*scale,
  };
  const pad=item.kind==='shout'?15:item.preset?.doubleFrame?9:6;
  const minX=Math.min(-pad,tip.x-6),minY=Math.min(-pad,tip.y-6);
  const maxX=Math.max(width+pad,tip.x+6),maxY=Math.max(height+pad,tip.y+6);
  return {bubble,viewBox:`${minX.toFixed(1)} ${minY.toFixed(1)} ${(maxX-minX).toFixed(1)} ${(maxY-minY).toFixed(1)}`,textSize:Math.max(11.5,Math.min(18,width*0.24*(item.kind==='shout'?0.85:1)*((item.fontSize??22)/22)))};
}
const BORDER_HALO='rgba(52,58,70,0.55)';
function SplitButton({label,displayLabel,circle,description,value,noneValue,noneLabel,open,onToggle,onChange}:{label:string;displayLabel?:string;circle?:boolean;description?:string;value:string;noneValue?:string;noneLabel?:string;open:boolean;onToggle:()=>void;onChange:(value:string)=>void}){
  const isNone=noneValue!==undefined&&value===noneValue;
  return <span className="split-button-wrap">
    <button type="button" className={circle?'split-button split-circle':'split-button'} aria-label={label} title={description} aria-expanded={open} onClick={onToggle}><span className="split-swatch" style={isNone?undefined:{background:value}}></span>{circle?'':displayLabel??label}{circle?'':<span className="split-caret">▾</span>}</button>
    {open&&<span className="split-popover">
      {description&&<span className="split-description">{description}</span>}
      <span className="split-grid">{noneLabel&&<button type="button" className="split-color split-none-swatch" aria-label={noneLabel} title={noneLabel} onClick={()=>onChange(noneValue!)}></button>}{SPLIT_COLORS.map(([hex,name])=><button key={hex} type="button" className="split-color" aria-label={name} style={{background:hex}} onClick={()=>onChange(hex)}/>)}<label className="split-custom" title="カスタム色"><span className="rainbow-plus">+</span><input type="color" aria-label={label+'のカスタム色'} value={isNone?'#ffffff':value} onChange={e=>onChange(e.target.value)}/></label></span>
    </span>}
  </span>;
}

// Pages from a loaded project need their panel topology materialized
// (rebuilt from the panel polygons when the file carries none).
function prepareProjectPages(p:Project):PageData[]{
  return p.pages.map((pg,index)=>{
    const size={width:pg.page.width,height:pg.page.height};
    let nextTopology:PanelTopology;let nextPanels:Panel[];
    if(pg.topology){nextTopology=pg.topology;nextPanels=topologyToPanels(pg.topology,5,pg.panels);}
    else{nextTopology=buildPanelTopology(pg.panels,size).topology;if(validatePanelTopology(nextTopology).length)throw new Error(`ページ${index+1}のコマ割りの整合性がありません`);nextPanels=pg.panels;}
    return {...pg,panels:nextPanels,topology:nextTopology};
  });
}

// A host page (the local check surface) may hand the editor a project to
// open with, via window.__MPE_INITIAL_PROJECT__ set before this bundle
// runs. The published editor sets nothing and still opens blank; an
// injected project goes through the same normalization as a loaded file,
// and the previous autosave is left untouched until the user edits.
function injectedInitialProject():{project:Project|null;slotId:string|null;error:string|null}{
  try{
    const raw=(window as unknown as {__MPE_INITIAL_PROJECT__?:unknown}).__MPE_INITIAL_PROJECT__;
    if(raw){
      const p=normalizeProject(raw);
      return {project:{...p,pages:prepareProjectPages(p)},slotId:null,error:null};
    }
  }catch{/* fall through to the URL parameter */}
  // URL parameter injection (?mpeProject=<base64url JSON>&mpeSlot=<slot>):
  // lands in its own autosave slot (never 'main'), so opening the link
  // cannot overwrite the user's main autosave.
  try{
    const fromUrl=parseUrlProjectParams(window.location.search);
    if(fromUrl){
      const p=normalizeProject(fromUrl.project);
      return {project:{...p,pages:prepareProjectPages(p)},slotId:fromUrl.slotId,error:null};
    }
  }catch(error){
    return {project:null,slotId:null,error:error instanceof Error?error.message:'URLのプロジェクトを読み込めませんでした'};
  }
  return {project:null,slotId:null,error:null};
}

export default function App() {
  const [initial] = useState(()=>injectedInitialProject());
  const initialProject:Project|null = initial.error?null:initial.project;
  const [tool,setTool] = useState<Tool>('select');
  const [pages,setPages] = useState<PageData[]>(()=>initialProject?.pages ?? [initialPage]);
  const [currentPageId,setCurrentPageId] = useState(()=>initialProject?.pages[0].id ?? initialPage.id);
  const currentPage = pages.find(p=>p.id===currentPageId) ?? pages[0];
  const currentPageIndex = Math.max(0,pages.findIndex(p=>p.id===currentPage.id));
  const panels = currentPage.panels;
  const images = currentPage.images;
  const bubbles = currentPage.bubbles;
  const effects = currentPage.effects ?? [];
  const topology = currentPage.topology!;
  const pageSize = {width:currentPage.page.width,height:currentPage.page.height};
  const background = currentPage.page.background;
  const panelBorder: PanelBorderSettings = currentPage.page.panelBorder ?? DEFAULT_PANEL_BORDER;
  // Print settings: the page size includes the bleed; the trim line sits
  // `bleed` px inside the page edge and the safe area `safe` px inside
  // the trim. Defaults reproduce the long-standing fixed guides.
  const printSettings = currentPage.page.print ?? { bleed: 12, safe: 26 };
  const updateCurrentPage = (patch:Partial<PageData>|((p:PageData)=>Partial<PageData>)) => setPages(prev=>prev.map(p=>p.id===currentPageId?{...p,...(typeof patch==='function'?(patch as (p:PageData)=>Partial<PageData>)(p):patch)}:p));
  const setPanels = (v:Panel[]|((prev:Panel[])=>Panel[])) => updateCurrentPage(p=>({panels:typeof v==='function'?(v as (prev:Panel[])=>Panel[])(p.panels):v}));
  const setImages = (v:ImageItem[]|((prev:ImageItem[])=>ImageItem[])) => updateCurrentPage(p=>({images:typeof v==='function'?(v as (prev:ImageItem[])=>ImageItem[])(p.images):v}));
  const setBubbles = (v:Bubble[]|((prev:Bubble[])=>Bubble[])) => updateCurrentPage(p=>({bubbles:typeof v==='function'?(v as (prev:Bubble[])=>Bubble[])(p.bubbles):v}));
  const setEffects = (v:EffectItem[]|((prev:EffectItem[])=>EffectItem[])) => updateCurrentPage(p=>({effects:typeof v==='function'?(v as (prev:EffectItem[])=>EffectItem[])(p.effects??[]):v}));
  const setTopology = (v:PanelTopology) => updateCurrentPage({topology:v});
  const setPageSize = (v:{width:number;height:number}) => updateCurrentPage(p=>({page:{...p.page,width:v.width,height:v.height}}));
  const setBackground = (v:string|((prev:string)=>string)) => updateCurrentPage(p=>({page:{...p.page,background:typeof v==='function'?(v as (prev:string)=>string)(p.page.background):v}}));
  const setPanelBorder = (v:PanelBorderSettings|((prev:PanelBorderSettings)=>PanelBorderSettings)) => updateCurrentPage(p=>({page:{...p.page,panelBorder:typeof v==='function'?(v as (prev:PanelBorderSettings)=>PanelBorderSettings)(p.page.panelBorder??DEFAULT_PANEL_BORDER):v}}));
  const [customSize,setCustomSize] = useState(()=>initialProject?{width:initialProject.pages[0].page.width,height:initialProject.pages[0].page.height}:{width:PAGE_W,height:PAGE_H});
  const canvasScrollRef = useRef<HTMLDivElement|null>(null);
  const [assets,setAssets] = useState<ImageAsset[]>(()=>initialProject?.assets ?? []);

  const [selected,setSelected] = useState<string|null>(null);
  const [panningId,setPanningId] = useState<string|null>(null);
  const [groupingId,setGroupingId] = useState<string|null>(null);
  const [collapsedPanels,setCollapsedPanels] = useState<Set<string>>(new Set());
  const [selectedPanelId,setSelectedPanelId] = useState<string|null>(null);
  const pendingPanelIdRef = useRef<string|null>(null);
  const [recoveryRecord,setRecoveryRecord] = useState<AutosaveRecord|null>(null);
  const [autosaveReady,setAutosaveReady] = useState(false);
  const [recoveryResolved,setRecoveryResolved] = useState(()=>!!initialProject);
  const [recoveryCorrupted,setRecoveryCorrupted] = useState(false);
  const autosaveFailedRef = useRef(false);
  const [autosaveAlert,setAutosaveAlert] = useState<string|null>(null);
  const [hasUserEdited,setHasUserEdited] = useState(false);
  // Which autosave slot edits go to. External injection switches this to
  // its own slot so it can never overwrite the user's main autosave.
  const [autosaveSlotId,setAutosaveSlotId] = useState(()=>initial.slotId??'main');
  const [autosaveSlots,setAutosaveSlots] = useState<AutosaveSlotInfo[]>([]);
  const [autosaveHistory,setAutosaveHistory] = useState<AutosaveHistoryEntry[]>([]);
  const [newSlotName,setNewSlotName] = useState('');
  const [confirmDeleteSlotId,setConfirmDeleteSlotId] = useState<string|null>(null);
  const [confirmDeleteHistoryId,setConfirmDeleteHistoryId] = useState<string|null>(null);
  const refreshAutosaveLists=()=>{listAutosaveSlots().then(setAutosaveSlots).catch(()=>{});listAutosaveHistory().then(setAutosaveHistory).catch(()=>{});};
  const [zoom,setZoom] = useState(.62);
  const initialFitRef = useRef(false);
  const initialFitRafRef = useRef(0);
  const [exportScale,setExportScaleState] = useState(()=>{try{const v=Number(localStorage.getItem('mpe-export-scale'));return [1,2,3,4].includes(v)?v:2;}catch{return 2;}});
  const setExportScale=(v:number)=>{setExportScaleState(v);try{localStorage.setItem('mpe-export-scale',String(v));}catch{}};
  const [exportMenuOpen,setExportMenuOpen] = useState(false);
  const [frameHalo,setFrameHalo]=useState(false);
  const [history,setHistory] = useState<HistoryEntry[]>([]);
  const [future,setFuture] = useState<HistoryEntry[]>([]);
  const [splitStart,setSplitStart] = useState<Point|null>(null);
  const [snapGuides,setSnapGuides] = useState<SnapGuide[]>([]);
  const [splitEnd,setSplitEnd] = useState<Point|null>(null);
  const [notice,setNotice] = useState(()=>initial.error??(initialProject?(initial.slotId?`URLのプロジェクトを読み込みました（保存先スロット：${initial.slotId}）`:'作成済みテストページを読み込みました'):'準備完了'));
  const svgRef = useRef<SVGSVGElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const replaceModeRef = useRef<'frame'|'keepRect'>('frame');
  const replaceRef = useRef<HTMLInputElement>(null);
  const projectRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{id:string;start:Point;x:number;y:number;before:PageData}|null>(null);
  const boundaryDragRef = useRef<{id:string;start:Point;before:PanelTopology;beforePanels:PageData}|null>(null);
  const tailDragRef = useRef<{id:string;start:Point;tailX:number;tailY:number;tailIndex:number;before:PageData;orbit:TailOrbitState}|null>(null);
  const [boundaryDragUi,setBoundaryDragUi] = useState<{x:number;y:number;label:string}|null>(null);
  const [selectedEdgeId,setSelectedEdgeId] = useState<string|null>(null);
  const lastDividerTapRef = useRef<{edgeId:string;time:number}|null>(null);
  const isDividerDoubleTap = (detail:number,edgeId:string) => {const now=Date.now();const last=lastDividerTapRef.current;const hit=detail===2||(!!last&&last.edgeId===edgeId&&now-last.time<400);lastDividerTapRef.current=hit?null:{edgeId,time:now};return hit;};
  const [presetsExpanded,setPresetsExpanded] = useState(false);
  const [tailDragUi,setTailDragUi] = useState<{id:string;tailIndex:number;extended:boolean;orbit:TailOrbitState}|null>(null);
  const [tailSnapPulse,setTailSnapPulse] = useState<{x:number;y:number;key:number}|null>(null);
  const tailBaseDragRef = useRef<{id:string;tailIndex:number;before:PageData}|null>(null);
  const scaleDragRef = useRef<{id:string;handle:HandleId;before:PageData}|null>(null);
  const bubbleResizeRef = useRef<{id:string;handle:string;start:Point;orig:{x:number;y:number;width:number;height:number};before:PageData}|null>(null);
  const effectResizeRef = useRef<{id:string;handle:string;start:Point;orig:{x:number;y:number;width:number;height:number};before:PageData}|null>(null);
  const wheelBurstRef = useRef<{active:boolean;timer:number|undefined}>({active:false,timer:undefined});
  const snapshot = ():HistoryEntry => ({kind:'page',pageId:currentPageId,page:currentPage});
  const structureSnapshot = ():HistoryEntry => ({kind:'structure',pages,currentPageId});
  const restorePanels = (value:Panel[]) => { setPanels(value); setTopology(buildPanelTopology(value,pageSize).topology); };
  const commit = (next:{panels:Panel[];images:ImageItem[];bubbles:Bubble[]}) => { setHistory(h=>[...h.slice(-49),snapshot()]); setFuture([]); if(next.panels!==panels)restorePanels(next.panels);else setPanels(next.panels); setImages(next.images); setBubbles(next.bubbles); setHasUserEdited(true); };
  const commitElements = (next:{images:ImageItem[];bubbles:Bubble[];effects?:EffectItem[]}) => { setHistory(h=>[...h.slice(-49),snapshot()]); setFuture([]); setImages(next.images); setBubbles(next.bubbles); if(next.effects)setEffects(next.effects); setHasUserEdited(true); };
  const commitTopology = (nextTopology:PanelTopology,nextImages:ImageItem[]) => { const nextPanels=topologyToPanels(nextTopology,5,panels); setHistory(h=>[...h.slice(-49),snapshot()]); setFuture([]); setTopology(nextTopology); setPanels(nextPanels); setImages(nextImages); setHasUserEdited(true); };
  const project:Project = useMemo(()=>({version:3,pages,assets:assetsForSave(pages,assets)}),[pages,assets]);
  const clientPoint = (clientX:number,clientY:number):Point => {
    const svg=svgRef.current; if(!svg) return {x:0,y:0};
    const p=svg.createSVGPoint(); p.x=clientX; p.y=clientY;
    const matrix=svg.getScreenCTM(); if(!matrix) return {x:0,y:0};
    const q=p.matrixTransform(matrix.inverse()); return {x:q.x,y:q.y};
  };
  const point = (e:PointerEvent<SVGSVGElement>):Point => clientPoint(e.clientX,e.clientY);
  const pointInPolygon = (points:Point[],p:Point) => {
    let inside=false;
    for(let i=0,j=points.length-1;i<points.length;j=i++){
      const a=points[i],b=points[j];
      if(((a.y>p.y)!==(b.y>p.y))&&(p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x))inside=!inside;
    }
    return inside;
  };
  const pointInPanel = (panel:Panel,p:Point) => pointInPolygon(panel.points,p);
  const gutter = panelBorder.gutter ?? 0;
  const panelFill = (panel:Panel) => panel.fill ?? panelBorder.fill ?? 'none';
  const panelFrameColor = (panel:Panel) => panel.borderColor ?? panelBorder.color;
  const panelFrameWidth = (panel:Panel) => panel.borderWidth ?? panelBorder.width;
  const panelFrameVisible = (panel:Panel) => panel.borderVisible ?? panelBorder.visible;
  const panelFrameStyle = (panel:Panel) => panel.borderStyle ?? panelBorder.borderStyle ?? 'solid';
  const panelFramePath = (panel:Panel,points:Point[]) => panelFrameStyle(panel)==='rounded'?roundedPointsToPath(points):pointsToPath(points);
  const panelFrameDash = (panel:Panel) => panelFrameStyle(panel)==='dashed'?`${panelFrameWidth(panel)*3} ${panelFrameWidth(panel)*2}`:undefined;
  const toneFill = (fill:string) => fill==='tone'?'url(#tone-dots)':fill==='tone-light'?'url(#tone-dots-light)':fill==='tone-dark'?'url(#tone-dots-dark)':fill;
  const applyPanelStyleToAll = (source:Panel) => { commit({panels:panels.map(panel=>({...panel,fill:source.fill,borderColor:source.borderColor,borderWidth:source.borderWidth,borderVisible:source.borderVisible,borderStyle:source.borderStyle})),images,bubbles}); setNotice('このコマの見た目を全コマに適用しました'); };
  const applyLayoutToAllPages = () => { if(pages.length<2)return; pushStructureHistory(); setPages(prev=>prev.map(pg=>{ if(pg.id===currentPageId)return pg; const idMap=new Map<string,string>(); const nid=(id:string)=>{ if(!idMap.has(id))idMap.set(id,uid()); return idMap.get(id)!; }; const panelsCopy=currentPage.panels.map(panel=>({...panel,id:nid(panel.id),points:panel.points.map(pt=>({...pt}))})); const imagesCopy=currentPage.images.map(im=>({...im,id:uid(),panelId:im.panelId?idMap.get(im.panelId)??null:null})); const bubblesCopy=currentPage.bubbles.map(b=>({...b,id:uid(),panelId:b.panelId?idMap.get(b.panelId)??null:b.panelId})); const effectsCopy=(currentPage.effects??[]).map(ef=>({...ef,id:uid(),panelId:ef.panelId?idMap.get(ef.panelId)??null:null})); return {...pg,page:{...pg.page,panelBorder:currentPage.page.panelBorder?{...currentPage.page.panelBorder}:pg.page.panelBorder},panels:panelsCopy,images:imagesCopy,bubbles:bubblesCopy,effects:effectsCopy,topology:undefined}; })); setHasUserEdited(true); setNotice('コマ割りと画像・吹き出し群を全ページに複製適用しました'); };
  const updatePanelStyle = (panelId:string,patch:Partial<Panel>) => {
    commit({panels:panels.map(panel=>panel.id===panelId?{...panel,...patch}:panel),images,bubbles});
  };
  const displayBoundsOf = (panel:Panel) => gutter>0 ? panelDisplayBounds(topology,panel.id,gutter) : panelBounds(panel.points);
  const displayPolygonOf = (panel:Panel) => gutter>0 ? panelDisplayPolygon(topology,panel.id,gutter) : panel.points;
  // A frameless strip across the top is a title band. Its height is a
  // title decision, so dialogue allocation leaves it out instead of
  // proposing to grow or shrink it with the story panels.
  const isTitleBandPanel = (panel:Panel) => {
    if(panel.borderVisible!==false)return false;
    const bd=displayBoundsOf(panel);
    return bd.top<=pageSize.height*0.02&&bd.height<=pageSize.height*0.2&&bd.width>=pageSize.width*0.8;
  };
  // Polygon area scaled into display (gutter-inset) space, so diagonal
  // panels do not claim the whole bounding box in allocation shares.
  const panelAllocationArea = (panel:Panel) => {
    const raw=panelBounds(panel.points);
    const display=displayBoundsOf(panel);
    let twiceArea=0;
    panel.points.forEach((point,index)=>{
      const next=panel.points[(index+1)%panel.points.length];
      twiceArea+=point.x*next.y-next.x*point.y;
    });
    const polygonArea=Math.abs(twiceArea)/2;
    const rawArea=raw.width*raw.height;
    return rawArea>0?polygonArea*(display.width*display.height)/rawArea:display.width*display.height;
  };
  // Alignment-snap targets for a drag: the page, every panel frame, and
  // the other visible elements. A panel-clipped image being panned only
  // snaps to its own panel (center / flush edges), so framing never jumps
  // toward an unrelated element. Loose images keep their stage positions
  // (quarter / center / three-quarter verticals) as extra snap lines.
  const snapTargetsFor = (before:PageData,excludeIds:Set<string>,draggedId:string):SnapRect[] => {
    const draggedImage=before.images.find(i=>i.id===draggedId);
    if(draggedImage?.panelId){
      const panel=before.panels.find(item=>item.id===draggedImage.panelId);
      if(panel){const b=displayBoundsOf(panel);return [{x:b.left,y:b.top,width:b.width,height:b.height,frame:true}];}
    }
    const targets:SnapRect[]=[{x:0,y:0,width:pageSize.width,height:pageSize.height,frame:true}];
    for(const panel of before.panels){const b=displayBoundsOf(panel);targets.push({x:b.left,y:b.top,width:b.width,height:b.height,frame:true});}
    for(const item of [...before.images,...before.bubbles,...(before.effects??[])]){
      if(excludeIds.has(item.id)||item.hidden)continue;
      if('rotation' in item&&item.rotation!==0)continue;
      targets.push({x:item.x,y:item.y,width:item.width,height:item.height});
    }
    if(draggedImage&&!draggedImage.panelId){
      for(const ratio of [0.25,0.5,0.75])targets.push({x:pageSize.width*ratio,y:0,width:0,height:pageSize.height,centerOnly:true});
    }
    return targets;
  };
  // Drop targeting uses the framed (gutter-inset) polygon the user sees,
  // so dropping on the gutter between frames is a loose placement, not a
  // coin flip between the neighbouring panels.
  const panelAtDropPoint = (p:Point) => panels.find(panel=>pointInPolygon(displayPolygonOf(panel),p));
  const imageBounds = (image:ImageItem) => {
    const panel=image.panelId?panels.find(item=>item.id===image.panelId):undefined;
    return panel?displayBoundsOf(panel):undefined;
  };
  const imageTransform = (image:ImageItem) => {
    const cx=image.x+image.width/2,cy=image.y+image.height/2;
    return image.flipX?`rotate(${image.rotation} ${cx} ${cy}) translate(${2*cx} 0) scale(-1 1)`:`rotate(${image.rotation} ${cx} ${cy})`;
  };
  const split = (a:Point,b:Point) => {
    if(Math.hypot(b.x-a.x,b.y-a.y)<35){setNotice('分割線が短すぎます');return;}
    // Split directly on the topology: shared edges are cut once and both
    // neighboring faces stay connected. Panels are derived afterwards.
    const result=splitPanelTopology(topology,a,b,uid);
    if(result.issues.length){setNotice('分割結果に不整合があるため取り消しました：'+result.issues[0].message);return;}
    if(!result.splits.length){
      if(result.skipReasons.includes('too-small'))setNotice('分割するとコマが小さくなりすぎます');
      else if(result.skipReasons.includes('collinear'))setNotice('分割線が既存の境界と重なっています');
      else setNotice('分割線がコマを適切に横切っていません（非凸なコマは一度に割れません）');
      return;
    }
    const validationIssues=validatePanelTopology(result.topology,{requireFullPageCoverage:true});
    if(validationIssues.length){setNotice('分割結果に不整合があるため取り消しました：'+validationIssues[0].message);return;}
    let nextImages:ImageItem[]=[...images];
    for(const item of result.splits){
      nextImages=splitPanelImagePlacements(nextImages,item.sourcePanelId,item.panelIds[0],item.panelIds[1],uid);
    }
    const splitPanels=topologyToPanels(result.topology,5,panels);
    nextImages=nextImages.map(img=>{
      if(!img.panelId||!(img.coverMode||img.backgroundFixed))return img;
      const splitItem=result.splits.find(item=>item.panelIds.includes(img.panelId!));
      if(!splitItem)return img;
      const source=panels.find(p=>p.id===splitItem.sourcePanelId);
      const target=splitPanels.find(p=>p.id===img.panelId);
      if(!source||!target)return img;
      return remapImageToBounds(img,displayBoundsOf(source),gutter>0?panelDisplayBounds(result.topology,target.id,gutter):panelBounds(target.points));
    });
    commitTopology(result.topology,nextImages);setSelectedPanelId(null);setNotice('コマを分割しました');
  };
  const fitZoom = (size:{width:number;height:number}) => {
    const el=canvasScrollRef.current;
    if(!el||!el.clientWidth||!el.clientHeight)return;
    const next=Math.max(.12,Math.min(1.5,Math.min((el.clientWidth-48)/size.width,(el.clientHeight-48)/size.height)));
    setZoom(Math.round(next*100)/100);
  };
  const resizePage = (nextSize:{width:number;height:number}) => {
    if(nextSize.width===pageSize.width&&nextSize.height===pageSize.height)return;
    const resized=resizePageContents(panels,images,bubbles,pageSize,nextSize,gutter,effects);
    setHistory(h=>[...h.slice(-49),snapshot()]);setFuture([]);setPageSize(nextSize);setCustomSize(nextSize);setPanels(resized.panels);setTopology(resized.topology);setImages(resized.images);setBubbles(resized.bubbles);setEffects(resized.effects);setHasUserEdited(true);setNotice('ページサイズを変更しました');cancelAnimationFrame(initialFitRafRef.current);fitZoom(nextSize);
  };
  const changeGutter = (nextGutter:number) => {
    if(nextGutter===gutter)return;
    setHistory(h=>[...h.slice(-49),snapshot()]);setFuture([]);
    const remapped=images.map(img=>{
      const panel=img.panelId?panels.find(item=>item.id===img.panelId):undefined;
      if(!panel)return img;
      const before=gutter>0?panelDisplayBounds(topology,panel.id,gutter):panelBounds(panel.points);
      const after=nextGutter>0?panelDisplayBounds(topology,panel.id,nextGutter):panelBounds(panel.points);
      return remapImageToBounds(img,before,after);
    });
    setImages(remapped);setPanelBorder(v=>({...v,gutter:nextGutter}));setHasUserEdited(true);
    setNotice(nextGutter>0?`コマ間隔を${nextGutter}pxにしました`:'コマ間隔をなくしました');
  };
  const applyPageDimension = (axis:'width'|'height',value:number) => {
    const next={width:axis==='width'?Math.round(value):pageSize.width,height:axis==='height'?Math.round(value):pageSize.height};
    if(!Number.isFinite(next.width)||!Number.isFinite(next.height)||next.width<PAGE_SIZE_MIN||next.width>PAGE_SIZE_MAX||next.height<PAGE_SIZE_MIN||next.height>PAGE_SIZE_MAX){setNotice(`ページサイズは${PAGE_SIZE_MIN}〜${PAGE_SIZE_MAX}pxで指定してください`);setCustomSize(pageSize);return;}
    resizePage(next);
  };
  const nearestBoundaryHit = (p:Point) => {
    const vertices=new Map(topology.vertices.map(v=>[v.id,v]));
    let best:{id:string;edgeId:string;distance:number}|null=null;
    for(const edge of topology.edges){
      const boundary=topology.boundaries.find(b=>b.id===edge.boundaryId);
      if(!boundary||boundary.fixed)continue;
      const a=vertices.get(edge.startVertexId),b=vertices.get(edge.endVertexId);
      if(!a||!b)continue;
      const dx=b.x-a.x,dy=b.y-a.y,len2=dx*dx+dy*dy;
      const t=len2?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/len2)):0;
      const distance=Math.hypot(p.x-(a.x+t*dx),p.y-(a.y+t*dy));
      if(distance<=18/zoom&&(!best||distance<best.distance))best={id:boundary.id,edgeId:edge.id,distance};
    }
    return best?{boundaryId:best.id,edgeId:best.edgeId}:null;
  };
  const nearestBoundary = (p:Point) => nearestBoundaryHit(p)?.boundaryId??null;
  const boundaryAxis = (id:string) => {const b=topology.boundaries.find(item=>item.id===id);return b&&Math.abs(b.normal.x)>=Math.abs(b.normal.y)?'ew-resize':'ns-resize';};
  // Aspect a shape settles toward when its size follows the text. A fixed
  // reference (instead of the current size) keeps repeated edits stable:
  // feeding the current aspect back made short vertical text squat wider
  // and wider, one column per character.
  const referenceAspect = (b:Bubble):number => {
    const table:Record<Bubble['kind'],[number,number]> = {
      oval:[0.68,1.45],rounded:[0.72,1.8],rect:[0.68,1.4],hex:[0.9,2],
      tag:[0.66,1.3],cloud:[0.82,1.8],shout:[0.78,1.45],
    };
    return table[b.kind][b.vertical?0:1];
  };
  // Size follows the text amount: typing grows the bubble, deleting
  // shrinks it back, always around its center and never past its panel
  // (or most of the page when loose). Frameless text keeps the old
  // grow-only behavior, since its box is just a text area.
  const fitBubbleForText = (b:Bubble,text:string,overrides:Partial<Bubble>={}):Partial<Bubble> => {
    const merged={...b,...overrides};
    if(!text.trim())return {...overrides,text};
    const panel=merged.panelId?panels.find(item=>item.id===merged.panelId):undefined;
    const bounds=panel?displayBoundsOf(panel):null;
    const maxWidth=Math.max(60,bounds?bounds.width-16:pageSize.width*0.85);
    const maxHeight=Math.max(48,bounds?bounds.height-16:pageSize.height*0.7);
    const frameless=merged.fill==='none'&&!(merged.strokeWidth??3);
    if(frameless){
      // Frameless text never wraps a line just because the box is short:
      // explicit line breaks are the columns (rows when horizontal), and
      // the box grows along the line direction to fit the longest line —
      // even over a hand-set size, which stays a floor. A line only
      // wraps once it would outgrow the panel itself, and then the
      // notice says so instead of wrapping silently. The needed size
      // includes the text box insets and layout padding; leaving them
      // out made the last glyph of a just-fitted column wrap into a
      // new column on its own.
      const fontSize=merged.fontSize;
      const lineSpacing=merged.lineSpacing??DEFAULT_LINE_SPACING;
      const letterSpacing=merged.letterSpacing??0;
      const lineLengths=text.split('\n').map(line=>Array.from(line).length);
      const layoutPad=Math.max(6,fontSize*0.22)*2;
      let neededWidth:number,neededHeight:number,wrapped=false;
      if(merged.vertical){
        const rowAdvance=fontSize*1.06+letterSpacing;
        const maxRows=Math.max(1,Math.floor((maxHeight-16-layoutPad)/rowAdvance));
        const rows=Math.min(Math.max(1,...lineLengths),maxRows);
        const columns=lineLengths.reduce((sum,len)=>sum+Math.max(1,Math.ceil(len/maxRows)),0);
        wrapped=columns>lineLengths.length;
        neededWidth=columns*fontSize*lineSpacing+fontSize*0.7+18;
        neededHeight=rows*rowAdvance+16+layoutPad+2;
      }else{
        const charAdvance=fontSize+letterSpacing;
        const maxChars=Math.max(1,Math.floor((maxWidth-18-layoutPad)/charAdvance));
        const chars=Math.min(Math.max(1,...lineLengths),maxChars);
        const rows=lineLengths.reduce((sum,len)=>sum+Math.max(1,Math.ceil(len/maxChars)),0);
        wrapped=rows>lineLengths.length;
        neededWidth=chars*charAdvance+18+layoutPad+2;
        neededHeight=rows*fontSize*lineSpacing+fontSize*0.6+16;
      }
      if(wrapped)setNotice('枠なし文字がコマに収まらないため折り返しました（改行で列を分けられます）');
      const width=Math.min(Math.max(b.width,neededWidth),Math.max(maxWidth,b.width));
      const height=Math.min(Math.max(b.height,neededHeight),Math.max(maxHeight,b.height));
      if(width===b.width&&height===b.height)return {...overrides,text};
      const {x,y}=anchoredBubblePosition(b,width,height,bounds);
      return {...overrides,text,width,height,x,y};
    }
    // Resizing the body must not stretch or shrink the tail: keep each
    // tail's drawn length, re-aimed from the new body.
    const withTail=(patch:Partial<Bubble>):Partial<Bubble>=>{
      const after=preserveTailLengths(b,{...b,...patch});
      return {...patch,tailX:after.tailX,tailY:after.tailY,tailLength:after.tailLength,extraTails:after.extraTails};
    };
    if(b.manualSize){
      // A hand-set size is a floor, not a cage: it survives text edits,
      // but grows just enough when the dialogue would overflow it. The
      // type size is never reduced to fit; growth stops at the panel
      // and the notice warns instead.
      const needed=requiredBubbleExtent({text,fontSize:merged.fontSize,vertical:merged.vertical,lineSpacing:merged.lineSpacing,letterSpacing:merged.letterSpacing,width:b.width,height:b.height,kind:merged.kind,fill:merged.fill,strokeWidth:merged.strokeWidth});
      if(merged.vertical&&needed>b.width){const width=Math.min(maxWidth,needed);if(needed>maxWidth)setNotice('セリフがコマに収まりません。コマを広げるか、セリフを短くしてください（文字サイズは変えていません）');return withTail({...overrides,text,width,x:anchoredBubblePosition(b,width,b.height,bounds).x});}
      if(!merged.vertical&&needed>b.height){const height=Math.min(maxHeight,needed);if(needed>maxHeight)setNotice('セリフがコマに収まりません。コマを広げるか、セリフを短くしてください（文字サイズは変えていません）');return withTail({...overrides,text,height,y:anchoredBubblePosition(b,b.width,height,bounds).y});}
      return {...overrides,text};
    }
    const aspect=referenceAspect(merged);
    const fitted=fitBubbleToText({text,fontSize:merged.fontSize,vertical:merged.vertical,lineSpacing:merged.lineSpacing,letterSpacing:merged.letterSpacing,currentWidth:aspect*200,currentHeight:200,kind:merged.kind,fill:merged.fill,strokeWidth:merged.strokeWidth});
    let width=Math.min(maxWidth,fitted.width);
    let height=Math.min(maxHeight,fitted.height);
    // Escape order when the dialogue does not fit: grow in the other
    // dimension (below), move inside the panel (the clamp below), and
    // only then warn — the type size stays as set throughout.
    if(fitted.width>maxWidth&&fitted.height>maxHeight)setNotice('セリフがコマに収まりません。コマを広げるか、セリフを短くしてください（文字サイズは変えていません）');
    else if(bounds){const advice=bubbleDialogueAdvice({...merged,text,width:Math.min(maxWidth,fitted.width),height:Math.min(maxHeight,fitted.height)},bounds);if((advice.occupancy??0)>0.42||advice.characters>44)setNotice(advice.advice);}
    // Capped in one dimension: give the text room in the other.
    if(width<fitted.width)height=Math.min(maxHeight,Math.max(height,requiredBubbleExtent({text,fontSize:merged.fontSize,vertical:merged.vertical,lineSpacing:merged.lineSpacing,letterSpacing:merged.letterSpacing,width,height:b.height,kind:merged.kind,fill:merged.fill,strokeWidth:merged.strokeWidth})));
    if(height<fitted.height&&merged.vertical)width=Math.min(maxWidth,Math.max(width,requiredBubbleExtent({text,fontSize:merged.fontSize,vertical:merged.vertical,lineSpacing:merged.lineSpacing,letterSpacing:merged.letterSpacing,width:b.width,height,kind:merged.kind,fill:merged.fill,strokeWidth:merged.strokeWidth})));
    // Bubbles in the panel's outer margin keep that margin and grow
    // inward; only central bubbles keep their center (bubble-layout).
    const {x,y}=anchoredBubblePosition(b,width,height,bounds);
    return withTail({...overrides,text,width,height,x,y});
  };
  // Keep bubbles anchored to their panel when its bounds move (boundary
  // drag, merge): preserve the relative center inside the panel.
  const remapBubblesForPanelChange = (list:Bubble[],oldPanels:Panel[],oldTopology:PanelTopology|undefined,newPanels:Panel[],newTopology:PanelTopology|undefined,panelIdMap?:Map<string,string>):Bubble[] => list.map(b=>{
    const targetId=(b.panelId&&panelIdMap?.get(b.panelId))||b.panelId;
    if(!b.panelId||!targetId)return b;
    const oldPanel=oldPanels.find(p=>p.id===b.panelId),newPanel=newPanels.find(p=>p.id===targetId);
    if(!oldPanel||!newPanel)return {...b,panelId:targetId};
    const ob=gutter>0&&oldTopology?panelDisplayBounds(oldTopology,oldPanel.id,gutter):panelBounds(oldPanel.points);
    const nb=gutter>0&&newTopology?panelDisplayBounds(newTopology,newPanel.id,gutter):panelBounds(newPanel.points);
    if(ob.width<=0||ob.height<=0)return {...b,panelId:targetId};
    const rx=(b.x+b.width/2-ob.left)/ob.width,ry=(b.y+b.height/2-ob.top)/ob.height;
    const cx=nb.left+rx*nb.width,cy=nb.top+ry*nb.height;
    const dx=cx-(b.x+b.width/2),dy=cy-(b.y+b.height/2);
    if(!dx&&!dy&&targetId===b.panelId)return b;
    return {...b,panelId:targetId,x:b.x+dx,y:b.y+dy,tailX:b.tailX+dx,tailY:b.tailY+dy,extraTails:b.extraTails?.map(t=>({...t,x:t.x+dx,y:t.y+dy}))};
  });
  // The page's standard dialogue size: the most common font size among
  // framed bubbles, so new bubbles match the page instead of resetting
  // to a fixed default.
  const pageBaseFontSize=():number=>{
    const counts=new Map<number,number>();
    for(const item of bubbles){if(item.fill==='none'&&!(item.strokeWidth??3))continue;counts.set(item.fontSize,(counts.get(item.fontSize)??0)+1);}
    let best=DEFAULT_FONT_SIZE,bestCount=0;
    for(const [size,count] of counts){if(count>bestCount){best=size;bestCount=count;}}
    return best;
  };
  const makeBubble = (p:Point,isText:boolean):Bubble => {
    const panelId=panels.find(panel=>pointInPanel(panel,p))?.id??null;
    let b=isText?textOnlyBubble(p,panelId):bubbleFromCatalog(pendingBubble,p,panelId,pageBaseFontSize());
    // The type size never shrinks to fit a small panel: the bubble is
    // moved inside instead, and if it still cannot fit, the notice
    // says so (widen the panel or shorten the line).
    if(b.panelId){const panel=panels.find(item=>item.id===b.panelId);if(panel){const bd=displayBoundsOf(panel);if(b.width>bd.width-16||b.height>bd.height-16)setNotice('吹き出しがコマより大きいため、はみ出して配置しました（文字サイズは変えていません）');}}
    if(bubbleInside&&b.panelId){const panel=panels.find(item=>item.id===b.panelId);if(panel){const bd=displayBoundsOf(panel);const m=8;const nx=Math.max(bd.left+m,Math.min(bd.right-b.width-m,b.x));const ny=Math.max(bd.top+m,Math.min(bd.bottom-b.height-m,b.y));b={...b,x:nx,y:ny,tailX:b.tailX+(nx-b.x),tailY:b.tailY+(ny-b.y)};b=snapBubbleToPanelEdges(b,bd);}}
    return b;
  };
  // Inline text editing. Placing a bubble goes straight into it: the
  // editor opens with the placeholder selected so typing replaces it.
  // The history snapshot is the just-placed state, so undo first
  // reverts the typed text and only then removes the bubble. Starting
  // another edit (or placing another bubble) flushes the pending one
  // first, so no typed text loses its undo step.
  const setEditingBubble=(id:string|null)=>{editingBubbleIdRef.current=id;setEditingBubbleId(id);};
  const flushInlineEdit=()=>{const entry=inlineSnapshotRef.current;inlineSnapshotRef.current=null;if(entry&&entry.kind==='page'&&JSON.stringify(entry.page.bubbles)!==JSON.stringify(bubbles)){setHistory(h=>[...h.slice(-49),entry]);setFuture([]);setHasUserEdited(true);}};
  const openFreshBubbleEditor=(b:Bubble)=>{inlineSnapshotRef.current={kind:'page',pageId:currentPageId,page:{...currentPage,bubbles:[...bubbles,b]}};inlineSelectAllRef.current=true;setEditingBubble(b.id);};
  const onDown = (e:PointerEvent<SVGSVGElement>) => {
    if(e.button!==0||preview)return;
    // Clicking the canvas returns keyboard focus to the page, so
    // Ctrl+C/V and arrow-key nudging work right after selecting.
    const active=document.activeElement as HTMLElement|null;
    if(active&&['INPUT','TEXTAREA','SELECT'].includes(active.tagName))active.blur();
    const p=point(e);
    if(selectedEdgeId)setSelectedEdgeId(null);
    if(tool==='select'){
      const hit=nearestBoundaryHit(p);
      if(hit&&isDividerDoubleTap(e.detail,hit.edgeId)){mergeWithNeighbor(hit.edgeId);return;}
      if(hit){selectDividerEdge(hit.edgeId);boundaryDragRef.current={id:hit.boundaryId,start:p,before:topology,beforePanels:currentPage};e.currentTarget.setPointerCapture(e.pointerId);setNotice(DIVIDER_SELECTED_NOTICE);return;}
    }
    if(tool==='split'){setSplitStart(p);e.currentTarget.setPointerCapture(e.pointerId);return;}
    if(tool==='bubble'||tool==='text'){
      // Keep this click from moving focus after placement: the inline
      // editor opens on pointerdown, and the click's default focus
      // change would blur it shut before any typing.
      e.preventDefault();
      const isText=tool==='text';
      const b=makeBubble(p,isText);
      flushInlineEdit();commit({panels,images,bubbles:[...bubbles,b]});setSelected(b.id);setSelectedPanelId(null);setTool('select');setLeftTab(prev=>prev==='text'?'text':'layers');openFreshBubbleEditor(b);setNotice('そのまま文字を入力できます');return;
    }
    if(tool==='image'){pendingPanelIdRef.current=resolveImagePlacementTarget(panelAtDropPoint(p)?.id,selectedPanelId,panels.map(panel=>panel.id));imageRef.current?.click();return;}
    let hitPanel:string|null=null;
    for(const panel of panels){if(pointInPanel(panel,p)){hitPanel=panel.id;break;}}
    setSelectedPanelId(hitPanel);setSelected(null);
  };
  const loadAsset = (file:File,library=false):Promise<ImageAsset> => new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>{const img=new Image();img.onload=()=>{
      // Sample the alpha channel so placement can tell a cutout (front
      // material) from an opaque backdrop without asking the user.
      let hasAlpha:boolean|undefined;
      try{
        const canvas=document.createElement('canvas');canvas.width=48;canvas.height=48;
        const ctx=canvas.getContext('2d');
        if(ctx){ctx.drawImage(img,0,0,48,48);const data=ctx.getImageData(0,0,48,48).data;hasAlpha=false;for(let i=3;i<data.length;i+=4){if(data[i]<250){hasAlpha=true;break;}}}
      }catch{hasAlpha=undefined;}
      resolve({id:uid(),src:String(reader.result),name:file.name,width:img.naturalWidth||img.width,height:img.naturalHeight||img.height,hasAlpha,library:library||undefined});
    };img.onerror=()=>reject(new Error('画像を読み込めません'));img.src=String(reader.result);};
    reader.onerror=()=>reject(new Error('画像を読み込めません'));
    reader.readAsDataURL(file);
  });
  // One builder for every placement entry point (library click, file
  // drop/picker, paste, sequential): placementForAsset decides the fit,
  // and the z-order follows its kind — background goes behind everything
  // already in the panel, everything else lands in front.
  const itemForAsset = (asset:ImageAsset,targetPanel:Panel|undefined,existing:ImageItem[],dropPoint?:Point):ImageItem => {
    const placement=placementForAsset(asset,{bounds:targetPanel?displayBoundsOf(targetPanel):undefined,panelImageCount:targetPanel?existing.filter(i=>i.panelId===targetPanel.id).length:0,pageSize,dropPoint});
    const {kind,...rect}=placement;
    // Front means front among images; bubbles and the panel frame keep
    // their place above a freshly placed image.
    const zIndex=kind==='background'
      ? Math.min(0,...existing.map((i,index)=>({i,z:effectiveZ('image',index,i.zIndex)})).filter(({i})=>i.panelId===targetPanel?.id).map(({z})=>z))-1
      : Math.max(0,...existing.map((i,index)=>effectiveZ('image',index,i.zIndex)))+1;
    return {id:uid(),assetId:asset.id,name:asset.name,...rect,rotation:0,panelId:targetPanel?.id??null,opacity:1,keepAspectRatio:true,zIndex};
  };
  // Every entry point lands through here: same commit, same selection
  // handoff (the placed image is selected, panel selection cleared).
  const commitPlacedImages = (items:ImageItem[]) => {
    if(!items.length)return;
    commitElements({images:[...images,...items],bubbles});
    setSelected(items[items.length-1].id);setSelectedPanelId(null);setTool('select');
  };
  // Target resolution shared by all entry points: explicit panel
  // (drop point / panel button), else the selected panel, else page.
  const resolveTargetPanel = (explicitPanelId?:string|null):Panel|undefined =>
    panels.find(panel=>panel.id===resolveImagePlacementTarget(explicitPanelId,selectedPanelId,panels.map(panel=>panel.id)));
  // Entry ownership (2026-12-15): an image brought in without a panel
  // in mind belongs to the first empty panel in reading order, never
  // loose on the page. Explicit placement (drop on the gutter, the
  // コマ外配置 buttons) stays available as the deliberate exception.
  const firstEmptyPanel = ():Panel|undefined => {
    const occupied=new Set(images.map(i=>i.panelId));
    return readingOrderPanels(panels).find(panel=>!occupied.has(panel.id));
  };
  const resolveEntryPanel = (explicitPanelId?:string|null):Panel|undefined =>
    resolveTargetPanel(explicitPanelId) ?? firstEmptyPanel();
  const loadImageItem = async (file:File,targetPanel:Panel|undefined,existing:ImageItem[],dropPoint?:Point):Promise<{asset:ImageAsset;item:ImageItem}> => {
    // Files brought in from outside join the material library, so the
    // image stays available (and saved) even if its placement is deleted.
    const asset=await loadAsset(file,true);
    return {asset,item:itemForAsset(asset,targetPanel,existing,dropPoint)};
  };
  const replaceSelectedImage = async (file:File) => {
    if(!image)return;
    try{
      const asset=await loadAsset(file);
      setAssets(current=>[...current,asset]);
      // Placement, panel and opacity survive; only the source image swaps.
      // The old asset stays in state so Undo can still resolve it, and it
      // drops out of the saved project once nothing references it.
      commitElements({images:replaceImageAsset(images,image.id,asset,imageBounds(image),replaceModeRef.current),bubbles});
      setNotice(file.name+' に差し替えました');
    }catch{setNotice('画像の読み込みに失敗しました');}
  };
  const alignSelectedSprite = (position:SpritePosition) => {
    if(!image||image.locked)return;
    commitElements({images:images.map(i=>i.id===image.id?{...i,...alignSprite(i,pageSize,position)}:i),bubbles});
    setNotice(position==='left'?'左に配置しました':position==='right'?'右に配置しました':'中央に配置しました');
  };
  const addImageFiles = async (files:FileList|File[],targetPanelId:string|null,dropPoint?:Point) => {
    const imageFiles=[...files].filter(file=>file.type.startsWith('image/'));
    if(!imageFiles.length){setNotice('画像ファイルがありません');return;}
    const targetPanel=resolveTargetPanel(targetPanelId);
    try{
      if(imageFiles.length===1){
        // A drop point outside every panel is a deliberate page
        // placement; without one, fall back to the first empty panel
        // and keep the file as material when there is none.
        const entryPanel=targetPanel ?? (dropPoint?undefined:firstEmptyPanel());
        if(!entryPanel&&!dropPoint){
          const asset=await loadAsset(imageFiles[0],true);
          setAssets(current=>[...current,asset]);
          pendingPanelIdRef.current=null;
          setNotice(`空きコマがないため「${imageFiles[0].name}」を素材に追加しました（配置していません）`);
          return;
        }
        const loaded=await loadImageItem(imageFiles[0],entryPanel,images,dropPoint);
        setAssets(current=>[...current,loaded.asset]);
        pendingPanelIdRef.current=null;
        commitPlacedImages([loaded.item]);
        setNotice(imageFiles[0].name+' を追加しました');
        return;
      }
      // Bulk add: one file per empty panel in reading order (starting at
      // the pointed-at/selected panel when it is empty). Files beyond the
      // empty panels stay in the material library unplaced instead of
      // stacking outside the panels.
      const occupied=new Set(images.map(i=>i.panelId));
      const empty=readingOrderPanels(panels).filter(panel=>!occupied.has(panel.id));
      const start=targetPanel?empty.findIndex(panel=>panel.id===targetPanel.id):-1;
      const ordered=start>0?[...empty.slice(start),...empty.slice(0,start)]:empty;
      const assets:ImageAsset[]=[];const items:ImageItem[]=[];
      for(const [index,file] of imageFiles.entries()){
        const asset=await loadAsset(file,true);assets.push(asset);
        const panel=ordered[index];
        if(panel)items.push(itemForAsset(asset,panel,[...images,...items]));
      }
      setAssets(current=>[...current,...assets]);
      pendingPanelIdRef.current=null;
      commitPlacedImages(items);
      const remaining=imageFiles.length-items.length;
      setNotice(items.length?`${items.length}枚を空きコマへ順に配置しました${remaining>0?`（あふれた${remaining}枚は素材に残しました）`:''}`:`空きコマがないため${imageFiles.length}枚を素材に追加しました`);
    }catch{setNotice('画像の読み込みに失敗しました');}
  };
  const onCanvasDragOver = (e:React.DragEvent<HTMLDivElement>) => {
    if(assetDrag){
      e.preventDefault();
      const p=clientPoint(e.clientX,e.clientY);
      const insidePage=p.x>=0&&p.y>=0&&p.x<=pageSize.width&&p.y<=pageSize.height;
      const panel=insidePage?panelAtDropPoint(p):undefined;
      e.dataTransfer.dropEffect=insidePage?'copy':'none';
      const point={x:Math.round(p.x),y:Math.round(p.y)};
      setAssetDrag(prev=>{
        if(!prev)return prev;
        // Skip no-op updates: dragover fires continuously and the ghost
        // only needs to move when the target or position visibly changes.
        if(prev.panelId===(panel?.id??null)&&prev.insidePage===insidePage&&prev.point&&Math.abs(prev.point.x-point.x)<2&&Math.abs(prev.point.y-point.y)<2)return prev;
        return {...prev,panelId:panel?.id??null,point,insidePage};
      });
      return;
    }
    // External files: keep the drop allowed; the unified drop preview
    // for files is a later unit.
    e.preventDefault();
  };
  const onCanvasDragLeave = (e:React.DragEvent<HTMLDivElement>) => {
    if(e.relatedTarget&&e.currentTarget.contains(e.relatedTarget as Node))return;
    setAssetDrag(prev=>prev?{...prev,panelId:null,point:null,insidePage:false}:prev);
  };
  const onDropImages = (e:React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const assetId=assetDrag?.assetId||e.dataTransfer.getData(ASSET_DRAG_MIME);
    if(assetId){
      // Same target rule as every other entry point: the panel under
      // the drop point, else the selected panel, else the page at the
      // drop point. Nothing lands outside the page.
      const asset=assets.find(a=>a.id===assetId);
      setAssetDrag(null);
      if(!asset)return;
      const p=clientPoint(e.clientX,e.clientY);
      if(p.x<0||p.y<0||p.x>pageSize.width||p.y>pageSize.height){setNotice('ページの外には配置できません');return;}
      placeAssetAt(asset,resolveTargetPanel(panelAtDropPoint(p)?.id),p);
      return;
    }
    const p=clientPoint(e.clientX,e.clientY);
    // Same framed-area hit test as material drag: dropping on the
    // gutter is a page drop, not a panel drop, for files too.
    addImageFiles(e.dataTransfer.files,panelAtDropPoint(p)?.id??null,p);
  };
  useEffect(()=>{
    const onPaste=(e:ClipboardEvent)=>{
      const files=e.clipboardData?.files;
      if(!files||![...files].some(file=>file.type.startsWith('image/')))return;
      e.preventDefault();
      addImageFiles(files,null);
    };
    window.addEventListener('paste',onPaste);
    return ()=>window.removeEventListener('paste',onPaste);
  });
  const startTailDrag = (e:PointerEvent<Element>,b:Bubble,tailIndex=-1) => {
    setSelected(b.id);setSelectedPanelId(null);
    const svg=svgRef.current;if(!svg)return;
    const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;const matrix=svg.getScreenCTM();if(!matrix)return;
    const q=p.matrixTransform(matrix.inverse());
    const tip=tailIndex<0?tailTip(b):tailTip(b,b.extraTails?.[tailIndex]??{x:b.tailX,y:b.tailY},false);
    const orbit=tailOrbitStateFor(b,tailIndex);tailDragRef.current={id:b.id,start:{x:q.x,y:q.y},tailX:tip.x,tailY:tip.y,tailIndex,before:currentPage,orbit};setTailDragUi({id:b.id,tailIndex,extended:orbit.extended,orbit});setNotice('トゲはクルクル回して向きを調整。外へ引っ張ると伸びます');
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const beginTailDrag = (e:PointerEvent<SVGCircleElement>,b:Bubble,tailIndex=-1) => {
    if(tool!=='select'||b.locked)return;
    e.stopPropagation();startTailDrag(e,b,tailIndex);
  };
  const beginTailBaseDrag = (e:PointerEvent<SVGCircleElement>,b:Bubble,tailIndex=-1) => {
    if(tool!=='select'||b.locked)return;
    e.stopPropagation();setSelected(b.id);setSelectedPanelId(null);
    tailBaseDragRef.current={id:b.id,tailIndex,before:currentPage};
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const beginDrag = (e:PointerEvent<SVGGElement>,id:string,x:number,y:number) => {
    if(e.button!==0||preview)return;
    // Creation tools act on the click wherever it lands, including on top
    // of an image; let the event reach the canvas handler instead.
    if(tool!=='select')return;
    e.stopPropagation();
    const lockedItem=[...images,...bubbles,...effects].find(item=>item.id===id);
    if(lockedItem?.locked){setSelected(id);setNotice('ロックされています。レイヤー一覧から解除できます');return;}
    const altImage=images.find(item=>item.id===id);
    if(e.altKey&&altImage?.panelId){setSelectedPanelId(altImage.panelId);setSelected(null);setNotice('コマを選択しました（Alt+クリック）');return;}
    // A background-fixed image is selected first and adjusted second:
    // the first press only selects it, so framing the front material
    // never drags the backdrop by accident.
    if(altImage?.backgroundFixed&&selected!==id){setSelected(id);setSelectedPanelId(null);setNotice('背景を選択しました。ドラッグとホイールで構図を調節できます');return;}
    const start=clientPoint(e.clientX,e.clientY);
    // A panel boundary under the pointer wins over image panning: cover-fit
    // images span the whole panel, so without this the boundary would be
    // nearly impossible to grab while an image is present.
    if(tool==='select'&&images.some(image=>image.id===id)){
      const hit=nearestBoundaryHit(start);
      if(hit&&isDividerDoubleTap(e.detail,hit.edgeId)){mergeWithNeighbor(hit.edgeId);return;}
      if(hit){selectDividerEdge(hit.edgeId);boundaryDragRef.current={id:hit.boundaryId,start,before:topology,beforePanels:currentPage};e.currentTarget.setPointerCapture(e.pointerId);setNotice(DIVIDER_SELECTED_NOTICE);return;}
    }
    // Near the selected bubble's tail tip, the tail wins over moving the
    // bubble body (the tip often sits on the bubble's edge).
    const draggedBubble=bubbles.find(b=>b.id===id);
    if(draggedBubble&&selected===id){
      const tips=[tailTip(draggedBubble),...(draggedBubble.extraTails??[]).map(t=>tailTip(draggedBubble,t,false))];
      const nearest=tips.map((tip,index)=>({index:index-1,distance:Math.hypot(start.x-tip.x,start.y-tip.y)})).sort((a,b)=>a.distance-b.distance)[0];
      if(nearest&&nearest.distance<=30/zoom){startTailDrag(e,draggedBubble,nearest.index);return;}
    }
    setSelected(id);setPanningId(id);
    dragRef.current={id,start,x,y,before:currentPage};
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const beginScale = (e:PointerEvent<SVGRectElement>,image:ImageItem,handle:HandleId) => {
    if(tool!=='select'||image.locked)return;
    e.stopPropagation();setSelected(image.id);setSelectedPanelId(null);setPanningId(image.id);
    scaleDragRef.current={id:image.id,handle,before:currentPage};
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const beginEffectResize = (e:PointerEvent<SVGRectElement>,effect:EffectItem,handle:string) => {
    if(tool!=='select'||effect.locked)return;
    e.stopPropagation();setSelected(effect.id);setSelectedPanelId(null);
    effectResizeRef.current={id:effect.id,handle,start:clientPoint(e.clientX,e.clientY),orig:{x:effect.x,y:effect.y,width:effect.width,height:effect.height},before:currentPage};
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const beginBubbleResize = (e:PointerEvent<SVGRectElement>,b:Bubble,handle:string) => {
    if(tool!=='select'||b.locked)return;
    e.stopPropagation();setSelected(b.id);setSelectedPanelId(null);
    bubbleResizeRef.current={id:b.id,handle,start:clientPoint(e.clientX,e.clientY),orig:{x:b.x,y:b.y,width:b.width,height:b.height},before:currentPage};
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e:PointerEvent<SVGSVGElement>) => {
    const p=point(e);
    if(tool==='select'&&!dragRef.current&&!boundaryDragRef.current&&!tailDragRef.current&&!scaleDragRef.current&&svgRef.current){
      const hoverId=nearestBoundary(p);
      svgRef.current.style.cursor=hoverId?boundaryAxis(hoverId):'default';
    }
    if(tool==='split'&&splitStart){setSplitEnd(snapSplitLine(splitStart,p).end);return;}
    const scaleDrag=scaleDragRef.current;
    if(scaleDrag){
      setImages(v=>v.map(i=>{
        if(i.id!==scaleDrag.id)return i;
        const next=scaleFromHandle(i,i.rotation,scaleDrag.handle,p,{keepAspect:i.keepAspectRatio!==false,bounds:imageBounds(i)});
        return {...i,...next};
      }));
      return;
    }
    const effectResize=effectResizeRef.current;
    if(effectResize){
      const o=effectResize.orig,dx=p.x-effectResize.start.x,dy=p.y-effectResize.start.y,h=effectResize.handle;
      let x=o.x,y=o.y,width=o.width,height=o.height;
      if(h.includes('e'))width=o.width+dx;
      if(h.includes('w')){width=o.width-dx;x=o.x+dx;}
      if(h.includes('s'))height=o.height+dy;
      if(h.includes('n')){height=o.height-dy;y=o.y+dy;}
      width=Math.max(24,width);height=Math.max(24,height);
      if(h.includes('w'))x=o.x+o.width-width;
      if(h.includes('n'))y=o.y+o.height-height;
      setEffects(v=>v.map(effect=>effect.id===effectResize.id?{...effect,x,y,width,height}:effect));
      return;
    }
    const bubbleResize=bubbleResizeRef.current;
    if(bubbleResize){
      const o=bubbleResize.orig,dx=p.x-bubbleResize.start.x,dy=p.y-bubbleResize.start.y,h=bubbleResize.handle;
      let x=o.x,y=o.y,width=o.width,height=o.height;
      if(h.includes('e'))width=o.width+dx;
      if(h.includes('w')){width=o.width-dx;x=o.x+dx;}
      if(h.includes('s'))height=o.height+dy;
      if(h.includes('n')){height=o.height-dy;y=o.y+dy;}
      if(e.shiftKey&&h.length===2){const scale=Math.max(width/o.width,height/o.height);width=o.width*scale;height=o.height*scale;if(h.includes('w'))x=o.x+o.width-width;if(h.includes('n'))y=o.y+o.height-height;}
      if(!e.altKey&&!e.shiftKey){
        const snapped=snapRectEdges({left:h.includes('w')?x:undefined,right:h.includes('e')?x+width:undefined,top:h.includes('n')?y:undefined,bottom:h.includes('s')?y+height:undefined},snapTargetsFor(bubbleResize.before,new Set([bubbleResize.id]),bubbleResize.id),9/zoom,{x,y,width,height});
        if(snapped.edges.left!==undefined){width+=x-snapped.edges.left;x=snapped.edges.left;}
        if(snapped.edges.right!==undefined)width=snapped.edges.right-x;
        if(snapped.edges.top!==undefined){height+=y-snapped.edges.top;y=snapped.edges.top;}
        if(snapped.edges.bottom!==undefined)height=snapped.edges.bottom-y;
        setSnapGuides(snapped.guides);
      }else setSnapGuides([]);
      width=Math.max(36,width);height=Math.max(28,height);
      if(h.includes('w'))x=o.x+o.width-width;
      if(h.includes('n'))y=o.y+o.height-height;
      setBubbles(v=>v.map(b=>{if(b.id!==bubbleResize.id)return b;const origin=bubbleResize.before.bubbles.find(item=>item.id===b.id)??b;return preserveTailLengths(origin,{...b,x,y,width,height,manualSize:true});}));
      return;
    }
    const tailBaseDrag=tailBaseDragRef.current;
    if(tailBaseDrag){setBubbles(v=>v.map(b=>{if(b.id!==tailBaseDrag.id)return b;const offset=tailBaseOffsetForPoint(b,p,tailBaseDrag.tailIndex);if(tailBaseDrag.tailIndex<0)return {...b,tailBaseAngle:offset};const extras=[...(b.extraTails??[])];if(extras[tailBaseDrag.tailIndex])extras[tailBaseDrag.tailIndex]={...extras[tailBaseDrag.tailIndex],baseAngle:offset};return {...b,extraTails:extras};}));return;}
    const tailDrag=tailDragRef.current;
    if(tailDrag){
      // Orbit drag: normally only the direction changes at the short
      // length; crossing the boundary snaps extended, coming back
      // inside snaps short (hysteresis lives in orbitTailPoint).
      const target=bubbles.find(b=>b.id===tailDrag.id);
      if(target){
        const result=orbitTailPoint(target,p,tailDrag.orbit);
        tailDrag.orbit={...tailDrag.orbit,extended:result.extended,direction:result.direction};
        if(result.snapped){
          setTailSnapPulse({x:result.point.x,y:result.point.y,key:Date.now()});
          setTailDragUi({id:tailDrag.id,tailIndex:tailDrag.tailIndex,extended:result.extended,orbit:tailDrag.orbit});
          setNotice(result.extended?'カチッ：トゲを伸ばしました（内側に戻すと短くなります）':'カチッ：トゲを短く戻しました');
        }
        setBubbles(v=>v.map(b=>{if(b.id!==tailDrag.id)return b;if(tailDrag.tailIndex<0)return {...b,tailX:result.point.x,tailY:result.point.y,tailLength:undefined};const extras=[...(b.extraTails??[])];if(extras[tailDrag.tailIndex])extras[tailDrag.tailIndex]={...extras[tailDrag.tailIndex],...result.point};return {...b,extraTails:extras};}));
      }
      return;
    }
    const boundaryDrag=boundaryDragRef.current;
    if(boundaryDrag){
      const boundary=boundaryDrag.before.boundaries.find(item=>item.id===boundaryDrag.id);
      if(!boundary)return;
      let delta=(p.x-boundaryDrag.start.x)*boundary.normal.x+(p.y-boundaryDrag.start.y)*boundary.normal.y;
      // Axis-aligned boundaries snap to the page center, thirds, the
      // 58/42 emphasis split, and the title-band line, so the standard
      // panel ratios land exactly; Alt drags freely.
      if(!e.altKey&&(Math.abs(Math.abs(boundary.normal.x)-1)<1e-6||Math.abs(Math.abs(boundary.normal.y)-1)<1e-6)){
        const vertical=Math.abs(boundary.normal.x)>Math.abs(boundary.normal.y);
        const sign=vertical?Math.sign(boundary.normal.x):Math.sign(boundary.normal.y);
        const extent=vertical?pageSize.width:pageSize.height;
        const position=(boundary.offset+delta)*sign;
        let best:number|null=null;
        for(const ratio of [0.13,1/3,0.42,1/2,0.58,2/3,0.87]){const d=extent*ratio-position;if(Math.abs(d)<=9/zoom&&(best===null||Math.abs(d)<Math.abs(best)))best=d;}
        if(best!==null){delta+=best*sign;const at=position+best;setSnapGuides([{axis:vertical?'x':'y',position:at,from:0,to:vertical?pageSize.height:pageSize.width}]);}
        else setSnapGuides([]);
      }else setSnapGuides([]);
      const moved=moveTopologyBoundary(boundaryDrag.before,boundaryDrag.id,delta);
      if(moved.ok){const nextPanels=topologyToPanels(moved.topology,5,panels);setTopology(moved.topology);setPanels(nextPanels);setBubbles(remapBubblesForPanelChange(boundaryDrag.beforePanels.bubbles,boundaryDrag.beforePanels.panels,boundaryDrag.beforePanels.topology,nextPanels,moved.topology));const vertical=Math.abs(boundary.normal.x)>Math.abs(boundary.normal.y);const extent=vertical?pageSize.width:pageSize.height;const sign=vertical?Math.sign(boundary.normal.x)||1:Math.sign(boundary.normal.y)||1;const pos=Math.max(0,Math.min(extent,(boundary.offset+delta)*sign));setBoundaryDragUi({x:p.x,y:p.y,label:`${Math.round(pos)} : ${Math.round(extent-pos)} px（${Math.round(pos/extent*100)}%）`});setNotice('境界を調整中');}
      else setNotice(moved.reason);
      return;
    }
    const d=dragRef.current;if(!d)return;
    let dx=p.x-d.start.x,dy=p.y-d.start.y;
    // A dragged bubble must keep part of itself on the page: fully
    // off-page bubbles are effectively lost, and the long-move tail
    // return then stretches the tail across the whole page.
    const draggedBubbleOrigin=d.before.bubbles.find(item=>item.id===d.id);
    if(draggedBubbleOrigin){
      const keep=48;
      dx=Math.max(-(draggedBubbleOrigin.x+draggedBubbleOrigin.width-keep),Math.min(pageSize.width-keep-draggedBubbleOrigin.x,dx));
      dy=Math.max(-(draggedBubbleOrigin.y+draggedBubbleOrigin.height-keep),Math.min(pageSize.height-keep-draggedBubbleOrigin.y,dy));
    }
    const draggedGroup=[...d.before.images,...d.before.bubbles,...(d.before.effects??[])].find(item=>item.id===d.id)?.groupId;
    const inDragGroup=(item:{id:string;groupId?:string;locked?:boolean})=>item.id===d.id||(draggedGroup!==undefined&&item.groupId===draggedGroup&&!item.locked);
    // Alignment snap: edges/center of the dragged element (or the group
    // union) stick to page / panel / other-element lines, with guides
    // drawn while the snap holds. Alt drags freely. Rotated images keep
    // free movement (their axis-aligned box is not what the eye aligns).
    const draggedOrigin=[...d.before.images,...d.before.bubbles,...(d.before.effects??[])].find(item=>item.id===d.id);
    const draggedRotated=draggedOrigin!==undefined&&'rotation' in draggedOrigin&&draggedOrigin.rotation!==0;
    if(!e.altKey&&draggedOrigin&&!draggedRotated){
      const members=[...d.before.images,...d.before.bubbles,...(d.before.effects??[])].filter(inDragGroup);
      const left=Math.min(...members.map(m=>m.x)),top=Math.min(...members.map(m=>m.y));
      const right=Math.max(...members.map(m=>m.x+m.width)),bottom=Math.max(...members.map(m=>m.y+m.height));
      const looseImage=d.before.images.some(i=>i.id===d.id&&!i.panelId);
      const snapped=snapRectMove({x:left+dx,y:top+dy,width:right-left,height:bottom-top},snapTargetsFor(d.before,new Set(members.map(m=>m.id)),d.id),(looseImage?16:9)/zoom);
      dx+=snapped.x-(left+dx);dy+=snapped.y-(top+dy);
      setSnapGuides(snapped.guides);
    }else setSnapGuides([]);
    setImages(v=>v.map(i=>{
      if(!inDragGroup(i))return i;
      const origin=d.before.images.find(item=>item.id===i.id)??i;
      const moved={...i,x:origin.x+dx,y:origin.y+dy};
      const bounds=imageBounds(i);
      if(bounds&&i.rotation===0)return {...moved,...clampPan(moved,bounds)};
      return moved;
    }));
    setBubbles(v=>v.map(b=>{
      if(!inDragGroup(b))return b;
      const origin=d.before.bubbles.find(item=>item.id===b.id)??b;
      return {...b,x:origin.x+dx,y:origin.y+dy,tailX:origin.tailX+dx,tailY:origin.tailY+dy,extraTails:origin.extraTails?.map(t=>({...t,x:t.x+dx,y:t.y+dy}))};
    }));
    setEffects(v=>v.map(effect=>{
      if(!inDragGroup(effect))return effect;
      const origin=(d.before.effects??[]).find(item=>item.id===effect.id)??effect;
      return {...effect,x:origin.x+dx,y:origin.y+dy};
    }));
  };
  // Drags that end where they started (plain clicks, rejected boundary
  // moves) must not push history or clear the redo stack.
  const snapshotChanged = (before:PageData) => {
    const pack=(s:PageData)=>JSON.stringify({panels:s.panels,images:s.images,bubbles:s.bubbles,effects:s.effects??[],topology:s.topology,page:s.page});
    return pack(before)!==pack(currentPage);
  };
  const pageHistoryEntry = (page:PageData):HistoryEntry => ({kind:'page',pageId:currentPageId,page});
  const onUp = (e:PointerEvent<SVGSVGElement>) => {setPanningId(null);setSnapGuides([]);setBoundaryDragUi(null);
    if(tool==='split'&&splitStart){split(splitStart,snapSplitLine(splitStart,point(e)).end);setSplitStart(null);setSplitEnd(null);}
    // Capture snapshots before clearing refs: state updaters run during render,
    // after this handler returns, so reading the refs inside an updater would
    // dereference null and crash the whole tree.
    const boundaryDrag=boundaryDragRef.current;
    if(boundaryDrag){boundaryDragRef.current=null;if(snapshotChanged(boundaryDrag.beforePanels)){setHistory(h=>[...h.slice(-49),pageHistoryEntry(boundaryDrag.beforePanels)]);setFuture([]);const remapped=remapImagesForPanelChange(images,boundaryDrag.beforePanels.panels,panels,boundaryDrag.beforePanels.topology,topology,gutter);if(remapped!==images)setImages(remapped);setHasUserEdited(true);setNotice('コマ境界を調整しました');}}
    const tailBaseDrag=tailBaseDragRef.current;
    if(tailBaseDrag){tailBaseDragRef.current=null;if(snapshotChanged(tailBaseDrag.before)){setHistory(h=>[...h.slice(-49),pageHistoryEntry(tailBaseDrag.before)]);setFuture([]);setHasUserEdited(true);setNotice('とげのつけ根を調整しました');}}
    const tailDrag=tailDragRef.current;
    if(tailDrag){tailDragRef.current=null;setTailDragUi(null);if(snapshotChanged(tailDrag.before)){setHistory(h=>[...h.slice(-49),pageHistoryEntry(tailDrag.before)]);setFuture([]);setHasUserEdited(true);setNotice('吹き出しのトゲ先端を調整しました');}}
    const drag=dragRef.current;
    if(drag){
      dragRef.current=null;
      const originBubble=drag.before.bubbles.find(item=>item.id===drag.id);
      if(originBubble){
        const p=point(e);const dx=p.x-drag.start.x,dy=p.y-drag.start.y;
        const longMove=Math.hypot(dx,dy)>=Math.max(40,Math.min(originBubble.width,originBubble.height)*.7);
        const tailReturnDistance=Math.hypot(originBubble.tailX-(originBubble.x+dx+originBubble.width/2),originBubble.tailY-(originBubble.y+dy+originBubble.height/2));
        const tailWouldStretch=longMove&&originBubble.tailFixed!==true&&tailReturnDistance>Math.max(360,Math.min(pageSize.width,pageSize.height)*0.75);
        if((originBubble.tailFixed===true||longMove)&&!tailWouldStretch){
          // Point back toward where the tail was, but keep its original
          // length: returning the tip itself stretched the tail to its
          // maximum every time a bubble was moved a long way.
          setBubbles(v=>v.map(b=>b.id===drag.id?preserveTailLengths(originBubble,{...b,tailX:originBubble.tailX,tailY:originBubble.tailY,extraTails:originBubble.extraTails}):b));
          if(longMove&&originBubble.tailFixed!==true)setNotice('移動に合わせてトゲの向きを元の位置に合わせました');
        }
      }
      if(snapshotChanged(drag.before)){setHistory(h=>[...h.slice(-49),pageHistoryEntry(drag.before)]);setFuture([]);setHasUserEdited(true);}
    }
    const effectResize=effectResizeRef.current;
    if(effectResize){effectResizeRef.current=null;if(snapshotChanged(effectResize.before)){setHistory(h=>[...h.slice(-49),pageHistoryEntry(effectResize.before)]);setFuture([]);setHasUserEdited(true);setNotice('効果線の大きさを調整しました');}}
    const bubbleResize=bubbleResizeRef.current;
    if(bubbleResize){bubbleResizeRef.current=null;if(snapshotChanged(bubbleResize.before)){setHistory(h=>[...h.slice(-49),pageHistoryEntry(bubbleResize.before)]);setFuture([]);setHasUserEdited(true);setNotice('吹き出しの大きさを調整しました（文字を変えてもこの大きさを保ちます）');}}
    const scaleDrag=scaleDragRef.current;
    if(scaleDrag){scaleDragRef.current=null;if(snapshotChanged(scaleDrag.before)){setHistory(h=>[...h.slice(-49),pageHistoryEntry(scaleDrag.before)]);setFuture([]);setHasUserEdited(true);setNotice('画像の大きさを調整しました');}}
  };
  // Wheel over an image zooms it around the cursor, like pinching inside an
  // Instagram Layout cell. A burst of wheel events is one undo step.
  useEffect(()=>{
    const svg=svgRef.current;if(!svg)return;
    const onWheel=(e:WheelEvent)=>{
      const p=clientPoint(e.clientX,e.clientY);
      if(e.ctrlKey||e.metaKey){
        e.preventDefault();
        const dy0=e.deltaMode===1?e.deltaY*16:e.deltaY;
        const next=Math.max(.12,Math.min(3,zoom*Math.exp(-dy0*0.0015)));
        if(Math.abs(next-zoom)<1e-6)return;
        const scrollEl=canvasScrollRef.current;
        setZoom(Math.round(next*1000)/1000);
        // Keep the page point under the cursor stationary.
        requestAnimationFrame(()=>{if(!scrollEl||!svgRef.current)return;const rect2=svgRef.current.getBoundingClientRect();scrollEl.scrollLeft+=(rect2.left+p.x*next)-e.clientX;scrollEl.scrollTop+=(rect2.top+p.y*next)-e.clientY;});
        return;
      }
      const target=[...images].reverse().find(image=>{
        if(!pointInPlacement(image,image.rotation,p))return false;
        const panel=image.panelId?panels.find(item=>item.id===image.panelId):undefined;
        return !panel||pointInPanel(panel,p);
      });
      if(!target)return;
      e.preventDefault();
      const dy=e.deltaMode===1?e.deltaY*16:e.deltaY;
      const factor=Math.min(1.3,Math.max(1/1.3,Math.exp(-dy*0.001)));
      const zoomed=zoomAtPoint(target,p,factor,imageBounds(target));
      // Zooming against the cover limit changes nothing; do not record it.
      if(Math.abs(zoomed.x-target.x)<1e-9&&Math.abs(zoomed.y-target.y)<1e-9&&Math.abs(zoomed.width-target.width)<1e-9&&Math.abs(zoomed.height-target.height)<1e-9)return;
      if(!wheelBurstRef.current.active){
        wheelBurstRef.current.active=true;
        setHistory(h=>[...h.slice(-49),snapshot()]);setFuture([]);
      }
      window.clearTimeout(wheelBurstRef.current.timer);
      wheelBurstRef.current.timer=window.setTimeout(()=>{wheelBurstRef.current.active=false;},600);
      setSelected(target.id);setSelectedPanelId(null);setHasUserEdited(true);
      setImages(v=>v.map(i=>i.id===target.id?{...i,...zoomAtPoint(i,p,factor,imageBounds(i))}:i));
    };
    svg.addEventListener('wheel',onWheel,{passive:false});
    return ()=>svg.removeEventListener('wheel',onWheel);
  });
  const inverseEntry = (entry:HistoryEntry):HistoryEntry => entry.kind==='structure'
    ? structureSnapshot()
    : {kind:'page',pageId:entry.pageId,page:pages.find(p=>p.id===entry.pageId)??entry.page};
  const applyHistoryEntry = (entry:HistoryEntry) => {
    // Undo/redo across a page-size change must refit the zoom the same
    // way resizePage does, or the restored page overflows the viewport.
    const targetSize=entry.kind==='structure'
      ? (()=>{const target=entry.pages.find(p=>p.id===entry.currentPageId);return target?{width:target.page.width,height:target.page.height}:null;})()
      : {width:entry.page.page.width,height:entry.page.page.height};
    if(entry.kind==='structure'){setPages(entry.pages);setCurrentPageId(entry.currentPageId);const target=entry.pages.find(p=>p.id===entry.currentPageId);if(target)setCustomSize({width:target.page.width,height:target.page.height});}
    else{setPages(prev=>prev.map(p=>p.id===entry.pageId?entry.page:p));setCurrentPageId(entry.pageId);setCustomSize({width:entry.page.page.width,height:entry.page.page.height});}
    if(targetSize&&(targetSize.width!==pageSize.width||targetSize.height!==pageSize.height))fitZoom(targetSize);
    setSelected(null);setSelectedPanelId(null);setGroupingId(null);setHasUserEdited(true);
  };
  const undo=()=>{if(!history.length)return;const prev=history[history.length-1];setFuture(f=>[inverseEntry(prev),...f]);setHistory(h=>h.slice(0,-1));applyHistoryEntry(prev);};
  const redo=()=>{if(!future.length)return;const next=future[0];setHistory(h=>[...h,inverseEntry(next)]);setFuture(f=>f.slice(1));applyHistoryEntry(next);};
  const remove=()=>{if(!selected)return;if([...images,...bubbles,...effects].find(item=>item.id===selected)?.locked){setNotice('ロック中は削除できません');return;}commitElements({images:images.filter(i=>i.id!==selected),bubbles:bubbles.filter(b=>b.id!==selected),effects:effects.filter(effect=>effect.id!==selected)});setSelected(null);};
  
  useEffect(()=>{if(initialProject){setAutosaveReady(true);return;}let cancelled=false;loadAutosave().then(record=>{if(cancelled)return;setAutosaveReady(true);if(!record){setRecoveryResolved(true);return;}setRecoveryRecord(record);let valid=false;try{valid=Number.isFinite(record.savedAt)&&typeof record.project==='object'&&record.project!==null;if(valid)normalizeProject(record.project);}catch{valid=false;}if(valid){setNotice('前回の自動保存データがあります');}else{setRecoveryCorrupted(true);setNotice('自動保存データが破損しています');}}).catch(()=>{if(!cancelled){setRecoveryResolved(true);setAutosaveReady(true);setNotice('自動保存データを読み取れませんでした');}});return()=>{cancelled=true;};},[]);
  useEffect(()=>{if(!autosaveReady||!recoveryResolved||!hasUserEdited)return;const timer=window.setTimeout(()=>{saveAutosave(project,{slotId:autosaveSlotId}).then(()=>{if(autosaveFailedRef.current){autosaveFailedRef.current=false;setAutosaveAlert(null);setNotice('自動保存を再開しました');}}).catch((error:unknown)=>{if(autosaveFailedRef.current)return;autosaveFailedRef.current=true;const name=error instanceof Error?error.name:'';const quota=name==='QuotaExceededError'||(error instanceof Error&&/quota/i.test(error.message));const msg=quota?'自動保存できません（ブラウザの保存容量不足）。「保存」でファイルにバックアップしてください':'自動保存に失敗しました。「保存」でファイルにバックアップしてください';setAutosaveAlert(msg);setNotice(msg);});},900);return()=>window.clearTimeout(timer);},[project,autosaveReady,recoveryResolved,hasUserEdited,autosaveSlotId]);
  const [leftTab,setLeftTab] = useState<'presets'|'pages'|'layers'|'assets'|'text'|null>(()=>typeof window!=='undefined'&&window.innerWidth<=860?null:'layers');
  useEffect(()=>{if(leftTab==='pages')refreshAutosaveLists();},[leftTab]);
  // Before any catalog pick, B / context-menu placement keeps the plain
  // standard oval; choosing from the catalog replaces it.
  const [pendingBubble,setPendingBubble] = useState<BubbleCatalogItem>({name:'標準',group:'基本',kind:'oval',size:[175,255],tail:[-0.55,0.84],tailLength:38,preset:{wobble:0.9,wobbleSeed:1.2,tailWidth:12,tailCurve:0.25}});
  const [preview,setPreview] = useState(false);
  // Inspection-preview toggles: display only, never saved or exported.
  const [inspect,setInspect] = useState({order:false,small:false,gray:false,silent:false,area:false});
  const [editingBubbleId,setEditingBubbleId] = useState<string|null>(null);
  const [bubbleInside,setBubbleInside] = useState(true);
  const [exportWhiteBg,setExportWhiteBg] = useState(true);
  const [exportTrim,setExportTrim] = useState(false);
  const [showGuides,setShowGuides] = useState(false);
  const [spreadView,setSpreadView] = useState(false);
  const [skipPresetConfirm,setSkipPresetConfirm] = useState(false);
  const [assetQuery,setAssetQuery] = useState('');
  const [assetUnusedOnly,setAssetUnusedOnly] = useState(false);
  // Live internal material drag: which asset, and where it would land.
  // point is null until the drag enters the canvas; insidePage false
  // shows the no-drop state instead of a placement ghost.
  const [assetDrag,setAssetDrag] = useState<{assetId:string;panelId:string|null;point:Point|null;insidePage:boolean}|null>(null);
  const [recoveryDismissed,setRecoveryDismissed] = useState(false);
  const folderRef = useRef<HTMLInputElement>(null);
  const inlineSnapshotRef = useRef<HistoryEntry|null>(null);
  const inlineSelectAllRef = useRef(false);
  const editingBubbleIdRef = useRef<string|null>(null);
  const inlineEditorRef = useRef<HTMLTextAreaElement|null>(null);
  useEffect(()=>{
    if(!editingBubbleId)return;
    const raf=requestAnimationFrame(()=>{
      const el=inlineEditorRef.current;
      if(!el||editingBubbleIdRef.current!==editingBubbleId)return;
      if(document.activeElement!==el)el.focus();
      if(inlineSelectAllRef.current){inlineSelectAllRef.current=false;el.select();}
    });
    return ()=>cancelAnimationFrame(raf);
  },[editingBubbleId]);
  const dragLayerRef = useRef<string|null>(null);
  const [presetModalOpen,setPresetModalOpen] = useState(false);
  useEffect(()=>{const el=canvasScrollRef.current;if(!el)return;const wrap=el.querySelector('.page-wrap') as HTMLElement|null;if(!wrap)return;el.scrollLeft=Math.max(0,(wrap.offsetWidth-el.clientWidth)/2);el.scrollTop=Math.max(0,(wrap.offsetHeight-el.clientHeight)/2);},[leftTab]);
  // Open at whole-page fit instead of a fixed 62% that left the page small
  // in the middle of the workspace.
  useEffect(()=>{if(initialFitRef.current)return;initialFitRef.current=true;initialFitRafRef.current=requestAnimationFrame(()=>fitZoom({width:PAGE_W,height:PAGE_H}));return ()=>cancelAnimationFrame(initialFitRafRef.current);},[]);
  const presetOpen = leftTab==='presets';
  const setPresetOpen = (open:boolean|((v:boolean)=>boolean))=>{setLeftTab(prev=>{const next=typeof open==='function'?(open as (v:boolean)=>boolean)(prev==='presets'):open;return next?'presets':(prev==='presets'?null:prev);});};
  const [pendingPreset,setPendingPreset] = useState<PanelPreset|null>(null);
  const [confirmDeletePageId,setConfirmDeletePageId] = useState<string|null>(null);
  const [presetImageAssignments,setPresetImageAssignments] = useState<Record<string,number|null>>({});
  const [openSplit,setOpenSplit] = useState<string|null>(null);
  const [contextMenu,setContextMenu] = useState<{x:number;y:number;pageX:number;pageY:number;targetId:string|null;panelId:string|null}|null>(null);
  const clipboardRef = useRef<{kind:'bubble'|'image'|'effect';data:Bubble|ImageItem|EffectItem}|null>(null);
  const nudgeSnapshotRef = useRef<HistoryEntry|null>(null);
  useEffect(()=>{if(!contextMenu)return;const onDown=(event:MouseEvent)=>{if(!(event.target as HTMLElement).closest('.context-menu'))setContextMenu(null);};window.addEventListener('mousedown',onDown);return()=>window.removeEventListener('mousedown',onDown);},[contextMenu]);
  useEffect(()=>{if(!openSplit)return;const onDown=(event:MouseEvent)=>{if(!(event.target as HTMLElement).closest('.split-button-wrap'))setOpenSplit(null);};window.addEventListener('mousedown',onDown);return()=>window.removeEventListener('mousedown',onDown);},[openSplit]);
  const updateBackground=(value:string)=>{setHistory(h=>[...h.slice(-49),snapshot()]);setFuture([]);setBackground(value);setHasUserEdited(true);};
  const updatePageBorder=(patch:Partial<PanelBorderSettings>)=>{setHistory(h=>[...h.slice(-49),snapshot()]);setFuture([]);setPanelBorder(v=>({...v,...patch}));setHasUserEdited(true);};
  useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if(e.key!=='Escape')return;if(preview){setPreview(false);}else if(presetModalOpen){setPresetModalOpen(false);setPendingPreset(null);}else if(exportMenuOpen){setExportMenuOpen(false);}else if(contextMenu){setContextMenu(null);}else if(openSplit){setOpenSplit(null);}else if(pendingPreset){setPendingPreset(null);setPresetImageAssignments({});}else if(presetOpen){setPresetOpen(false);}else if(groupingId){setGroupingId(null);}else if(selectedEdgeId){setSelectedEdgeId(null);}else if(tool!=='select'){if(tool==='bubble'||tool==='text')setNotice('配置をキャンセルしました');setTool('select');}else{setSelected(null);setSelectedPanelId(null);}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[preview,presetModalOpen,exportMenuOpen,contextMenu,openSplit,pendingPreset,presetOpen,groupingId,selectedEdgeId,tool]);
  const applyPreset=(preset:PanelPreset)=>{
    let next:PageData;
    try{const assignments=pendingPreset?.id===preset.id?presetImageAssignments:suggestPresetImageAssignments(currentPage,preset);next=applyPresetToPage(currentPage,preset,uid,assignments);}catch(error){setNotice(error instanceof Error?error.message:'プリセットを適用できませんでした');return;}
    setHistory(h=>[...h.slice(-49),snapshot()]);setFuture([]);
    updateCurrentPage({panels:next.panels,topology:next.topology,images:next.images,bubbles:next.bubbles});
    setSelected(null);setSelectedPanelId(null);setGroupingId(null);setHasUserEdited(true);setPendingPreset(null);setPresetImageAssignments({});setPresetModalOpen(false);
    setNotice(`プリセット「${preset.name}」を適用しました（元に戻すで戻せます）`);
  };
  const requestPreset=(preset:PanelPreset)=>{
    if(!skipPresetConfirm&&(panels.length>1||images.length||bubbles.length)){setPresetImageAssignments(suggestPresetImageAssignments(currentPage,preset));setPendingPreset(preset);return;}
    applyPreset(preset);
  };
  const pushStructureHistory=()=>{setHistory(h=>[...h.slice(-49),structureSnapshot()]);setFuture([]);};
  const switchPage=(id:string)=>{if(id===currentPageId)return;setPendingPreset(null);setConfirmDeletePageId(null);const target=pages.find(p=>p.id===id);if(!target)return;setCurrentPageId(id);setSelected(null);setSelectedPanelId(null);setGroupingId(null);setCustomSize({width:target.page.width,height:target.page.height});fitZoom({width:target.page.width,height:target.page.height});};
  const addPage=()=>{setPendingPreset(null);pushStructureHistory();const page=createBlankPage(currentPage.page,uid);setPages(prev=>{const idx=prev.findIndex(p=>p.id===currentPageId);return [...prev.slice(0,idx+1),page,...prev.slice(idx+1)];});setCurrentPageId(page.id);setSelected(null);setSelectedPanelId(null);setGroupingId(null);setHasUserEdited(true);setNotice('ページを追加しました');};
  const duplicateCurrentPage=()=>{setPendingPreset(null);pushStructureHistory();const copy=duplicatePage(currentPage,uid);setPages(prev=>{const idx=prev.findIndex(p=>p.id===currentPageId);return [...prev.slice(0,idx+1),copy,...prev.slice(idx+1)];});setCurrentPageId(copy.id);setSelected(null);setSelectedPanelId(null);setGroupingId(null);setHasUserEdited(true);setNotice('ページを複製しました');};
  const deleteCurrentPage=()=>{
    if(pages.length<=1)return;
    // Two-step delete: the first click arms confirmation for this page,
    // the second deletes. Undo still restores the page afterwards.
    if(confirmDeletePageId!==currentPageId){setConfirmDeletePageId(currentPageId);setNotice('もう一度「削除」を押すとこのページを削除します');return;}
    setConfirmDeletePageId(null);setPendingPreset(null);pushStructureHistory();const idx=currentPageIndex;const next=pages.filter(p=>p.id!==currentPageId);setPages(next);const target=next[Math.min(idx,next.length-1)];setCurrentPageId(target.id);setCustomSize({width:target.page.width,height:target.page.height});setSelected(null);setSelectedPanelId(null);setGroupingId(null);setHasUserEdited(true);setNotice('ページを削除しました（元に戻すで復元できます）');};
  const moveCurrentPage=(dir:-1|1)=>{const idx=currentPageIndex;const swap=idx+dir;if(swap<0||swap>=pages.length)return;pushStructureHistory();setPages(prev=>{const next=[...prev];[next[idx],next[swap]]=[next[swap],next[idx]];return next;});setHasUserEdited(true);setNotice(dir<0?'ページを前へ移動しました':'ページを後へ移動しました');};
  useEffect(()=>{const onKeyDown=(event:KeyboardEvent)=>{const target=event.target as HTMLElement|null;const editing=target?.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(target?.tagName??'');if(editing)return;const mod=event.ctrlKey||event.metaKey;if(mod&&event.key.toLowerCase()==='z'){event.preventDefault();if(event.shiftKey)redo();else undo();return;}if(mod&&event.key.toLowerCase()==='y'){event.preventDefault();redo();return;}if(event.key==='PageDown'){event.preventDefault();const next=pages[currentPageIndex+1];if(next)switchPage(next.id);return;}if(event.key==='PageUp'){event.preventDefault();const prev=pages[currentPageIndex-1];if(prev)switchPage(prev.id);return;}if((event.key==='Delete'||event.key==='Backspace')&&!selected&&activeEdge){event.preventDefault();removeSelectedEdge();return;}if((event.key==='Delete'||event.key==='Backspace')&&selected){event.preventDefault();remove();return;}
    if(mod&&event.key.toLowerCase()==='d'){event.preventDefault();if(selected)duplicateElement(selected);return;}
    if(mod&&event.key.toLowerCase()==='c'){if(selected){copyElement(selected);}return;}
    if(mod&&event.key.toLowerCase()==='v'){event.preventDefault();pasteElement();return;}
    if(event.key.startsWith('Arrow')){event.preventDefault();const step=event.shiftKey?10:1;const dx=event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0;const dy=event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0;nudgeSelected(dx,dy);return;}
    if(event.key==='['&&selected){moveLayer(selected,'down');return;}
    if(event.key===']'&&selected){moveLayer(selected,'up');return;}
    const toolKeys:Record<string,Tool>={v:'select',c:'split',b:'bubble',t:'text',i:'image'};
    const nextTool=toolKeys[event.key.toLowerCase()];
    if(nextTool&&!mod){setTool(nextTool);return;}
    if(event.key.toLowerCase()==='p'&&!mod){setPresetOpen(v=>!v);setPendingPreset(null);return;}
    };window.addEventListener('keydown',onKeyDown);return()=>window.removeEventListener('keydown',onKeyDown);},[undo,redo,remove,selected,selectedEdgeId,pages,currentPageIndex,images,bubbles]);
  useEffect(()=>{const onKeyUp=(event:KeyboardEvent)=>{if(event.key.startsWith('Arrow'))finishNudge();};window.addEventListener('keyup',onKeyUp);return()=>window.removeEventListener('keyup',onKeyUp);},[images,bubbles]);
  const download=(blob:Blob,name:string):boolean=>{if(!isNonEmptyBlob(blob))return false;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.style.display='none';document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);return true;};
  const save=()=>{try{download(new Blob([JSON.stringify(project,null,2)],{type:'application/json'}),'manga-project.json');setNotice('プロジェクトを保存しました');}catch{setNotice('保存に失敗しました');}};
  const applyProject=(source:unknown,options:{slotId?:string}={})=>{const {project:p,repairs}=normalizeProjectWithReport(source);if(options.slotId)setAutosaveSlotId(options.slotId);const preparedPages=prepareProjectPages(p);setPages(preparedPages);setCurrentPageId(preparedPages[0].id);setCustomSize({width:preparedPages[0].page.width,height:preparedPages[0].page.height});setAssets(p.assets);setHistory([]);setFuture([]);setSelected(null);setSelectedPanelId(null);setGroupingId(null);setHasUserEdited(true);setRecoveryResolved(true);setRecoveryRecord(null);setRecoveryCorrupted(false);setNotice(repairs.length?`プロジェクトを読み込みました（修復：${repairs.join('、')}）`:'プロジェクトを読み込みました');fitZoom({width:preparedPages[0].page.width,height:preparedPages[0].page.height});};
  const load=(file:File)=>{if(file.size>64*1024*1024){setNotice('ファイルが大きすぎます（64MBまで読み込めます）');return;}const r=new FileReader();r.onerror=()=>setNotice('ファイルを読み取れませんでした');r.onload=()=>{let parsed:unknown;try{parsed=JSON.parse(String(r.result));}catch{setNotice('JSONとして読み取れませんでした（ファイルが破損している可能性があります）');return;}try{applyProject(parsed);}catch(error){setNotice(`読み込めませんでした：${error instanceof Error?error.message:'不明なエラー'}`);}};r.readAsText(file);};
  const restoreRecovery=()=>{if(!recoveryRecord)return;try{applyProject(recoveryRecord.project);}catch{setNotice('自動保存データを復元できません。破棄して続行してください。');}};
  const discardRecovery=()=>{clearAutosave().then(()=>{setRecoveryRecord(null);setRecoveryCorrupted(false);setRecoveryResolved(true);setNotice('自動保存データを破棄しました');}).catch(()=>setNotice('自動保存データを破棄できませんでした'));};
  const restoreAutosaveRecord=(record:AutosaveRecord,slotId?:string)=>{saveAutosaveHistory(project,'復元前の状態').then(refreshAutosaveLists).catch(()=>{});try{applyProject(record.project,slotId?{slotId}:{});setNotice('自動保存から復元しました（復元前の状態は履歴に残しました）');}catch{setNotice('自動保存データを復元できませんでした');}};
  const switchAutosaveSlot=(slotId:string)=>{setAutosaveSlotId(slotId);setNotice(`自動保存の保存先をスロット「${slotId}」に切り替えました`);};
  const createAutosaveSlot=()=>{const slotId=newSlotName.trim();if(!/^[a-z0-9][a-z0-9-]{0,31}$/.test(slotId)){setNotice('スロット名は英小文字・数字・ハイフン（先頭は英数字、32文字まで）で指定してください');return;}saveAutosave(project,{slotId,label:'手動スロット'}).then(()=>{setAutosaveSlotId(slotId);setNewSlotName('');refreshAutosaveLists();setNotice(`スロット「${slotId}」を作り、保存先に切り替えました`);}).catch(()=>setNotice('スロットを作れませんでした'));};
  const deleteAutosaveSlot=(slotId:string)=>{if(confirmDeleteSlotId!==slotId){setConfirmDeleteSlotId(slotId);return;}setConfirmDeleteSlotId(null);clearAutosave(slotId).then(()=>{if(autosaveSlotId===slotId)setAutosaveSlotId('main');refreshAutosaveLists();setNotice(`スロット「${slotId}」を削除しました`);}).catch(()=>setNotice('スロットを削除できませんでした'));};
  const deleteHistoryEntry=(historyId:string)=>{if(confirmDeleteHistoryId!==historyId){setConfirmDeleteHistoryId(historyId);return;}setConfirmDeleteHistoryId(null);deleteAutosaveHistoryEntry(historyId).then(()=>{refreshAutosaveLists();setNotice('履歴を1件削除しました');}).catch(()=>setNotice('履歴を削除できませんでした'));};
  // External interface (docs/EXTERNAL_API.md): a host page embedding the
  // editor can inject/read a project and request a PNG via postMessage.
  // Injection lands in its own autosave slot and snapshots the current
  // state to history first, so it never destroys the user's main save.
  const externalRef=useRef<{project:Project;applyProject:typeof applyProject;renderCurrentPng:(scale?:number)=>Promise<Blob|null>;takeFontEmbedWarning:()=>string;exportErrorRef:{current:string};fontEmbedFailuresRef:{current:Set<string>}}|null>(null);
  useEffect(()=>{externalRef.current={project,applyProject,renderCurrentPng,takeFontEmbedWarning,exportErrorRef,fontEmbedFailuresRef};});
  useEffect(()=>{
    const onMessage=async(event:MessageEvent)=>{
      const parsed=parseExternalRequest(event.data);
      if(parsed.kind==='ignore')return;
      const reply=(payload:unknown)=>{const target=event.source as Window|null;if(target)target.postMessage(payload,event.origin&&event.origin!=='null'?event.origin:'*');};
      if(parsed.kind==='error'){reply(externalError(parsed.id,parsed.code,parsed.message));return;}
      const {id,method,params}=parsed.request;
      const api=externalRef.current;
      if(!api){reply(externalError(id,'not_ready','エディタの準備ができていません'));return;}
      try{
        if(method==='ping'){reply(externalSuccess(id,{version:EXTERNAL_API_VERSION,methods:[...EXTERNAL_METHODS]}));return;}
        // Non-ping methods expose/overwrite project data: same-origin by
        // default, cross-origin only when explicitly allowed via
        // ?mpeAllowOrigin=<origin> on the editor URL.
        if(!isExternalOriginAllowed(event.origin,window.location.origin,parseAllowedExternalOrigins(window.location.search))){reply(externalError(id,'forbidden_origin','このoriginからは呼び出せません（同一origin、またはURLのmpeAllowOriginで許可されたoriginのみ）'));return;}
        if(method==='getProject'){reply(externalSuccess(id,{project:api.project}));return;}
        if(method==='loadProject'){
          const {project:source,slotId}=parseLoadProjectParams(params);
          const normalized=normalizeProject(source);
          await saveAutosaveHistory(api.project,'外部投入前の状態').catch(()=>{});
          api.applyProject(normalized,{slotId});
          await saveAutosave(normalized,{slotId,label:'外部投入'}).catch(()=>{});
          refreshAutosaveLists();
          reply(externalSuccess(id,{slotId,pages:normalized.pages.length}));
          return;
        }
        if(method==='exportPng'){
          const {scale}=parseExportPngParams(params);
          api.fontEmbedFailuresRef.current.clear();api.exportErrorRef.current='';
          const blob=await api.renderCurrentPng(scale);
          if(!blob){reply(externalError(id,'export_failed',api.exportErrorRef.current||'PNG出力に失敗しました'));return;}
          const warning=api.takeFontEmbedWarning();
          reply(externalSuccess(id,{dataUrl:await blobToDataUrl(blob),mimeType:'image/png',byteLength:blob.size,scale:scale??null,...(warning?{warning}:{})}));
          return;
        }
      }catch(error){
        reply(externalError(id,'invalid_request',error instanceof Error?error.message:'処理に失敗しました'));
      }
    };
    window.addEventListener('message',onMessage);
    return()=>window.removeEventListener('message',onMessage);
  },[]);
  // Reads size/background from the live SVG so exporting every page in a
  // loop (switching pages between exports) cannot capture stale state:
  // the viewBox carries the page size, and a white background is already
  // a rect inside the SVG (the transparent checker is editor-only).
  // Font faces that failed to embed during the current export, collected
  // across every render the export makes (ORA renders each layer plus a
  // merged image, 全ページ renders every page) so the final notice can warn
  // once, with every failed face named, instead of the success message
  // overwriting a warning raised mid-export.
  const fontEmbedFailuresRef=useRef<Set<string>>(new Set());
  const exportErrorRef=useRef<string>('');
  const takeFontEmbedWarning=():string=>{const labels=[...fontEmbedFailuresRef.current];fontEmbedFailuresRef.current.clear();return labels.length?`フォントを埋め込めませんでした（${labels.join('、')}）。代替フォントで出力しました`:'';};
  const buildExportSvg=async(mutate?:(clone:SVGSVGElement)=>void):Promise<string|null>=>{
    if(!svgRef.current)return null;
    const viewBox=(svgRef.current.getAttribute('viewBox')??'').split(/\s+/).map(Number);
    const width=viewBox[2],height=viewBox[3];
    if(!width||!height)return null;
    const clone=svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns','http://www.w3.org/2000/svg');
    // Trim crop: export only the finished size inside the bleed.
    const bleed=exportTrim?Math.min(printSettings.bleed,Math.floor(Math.min(width,height)/2)-1):0;
    if(bleed>0)clone.setAttribute('viewBox',`${bleed} ${bleed} ${width-bleed*2} ${height-bleed*2}`);
    clone.setAttribute('width',String(width-bleed*2));
    clone.setAttribute('height',String(height-bleed*2));
    clone.querySelectorAll('.editor-only').forEach(n=>n.remove());
    if(exportWhiteBg&&background==='transparent'){const rect=document.createElementNS('http://www.w3.org/2000/svg','rect');rect.setAttribute('width',String(width));rect.setAttribute('height',String(height));rect.setAttribute('fill','#ffffff');clone.insertBefore(rect,clone.firstChild?.nextSibling??null);}
    if(mutate)mutate(clone);
    const fontCss=await fontFaceCssForSvg(clone,labels=>labels.forEach(label=>fontEmbedFailuresRef.current.add(label))).catch(()=>{fontEmbedFailuresRef.current.add('不明なフォント');return '';});
    if(fontCss){const style=document.createElementNS('http://www.w3.org/2000/svg','style');style.textContent=fontCss;clone.insertBefore(style,clone.firstChild);}
    clone.querySelectorAll('foreignObject > div').forEach(n=>n.setAttribute('xmlns','http://www.w3.org/1999/xhtml'));
    return new XMLSerializer().serializeToString(clone);
  };
  const renderSvgCanvas=async(mutate?:(clone:SVGSVGElement)=>void,scale:number=exportScale):Promise<HTMLCanvasElement|null>=>{
    const svgText=await buildExportSvg(mutate);
    if(!svgText||!svgRef.current)return null;
    const viewBox=(svgRef.current.getAttribute('viewBox')??'').split(/\s+/).map(Number);
    const bleed=exportTrim?Math.min(printSettings.bleed,Math.floor(Math.min(viewBox[2],viewBox[3])/2)-1):0;
    const width=viewBox[2]-bleed*2,height=viewBox[3]-bleed*2;
    const sizeCheck=checkExportCanvasSize(width,height,scale);
    if(!sizeCheck.ok){exportErrorRef.current=sizeCheck.error??'出力サイズが上限を超えています';return null;}
    return new Promise(resolve=>{
      const url=URL.createObjectURL(new Blob([svgText],{type:'image/svg+xml'}));
      const img=new Image();
      img.onload=()=>{const c=document.createElement('canvas');c.width=sizeCheck.width;c.height=sizeCheck.height;const ctx=c.getContext('2d');if(!ctx||c.width!==sizeCheck.width||c.height!==sizeCheck.height){exportErrorRef.current='キャンバスを確保できませんでした。出力倍率を下げてください';URL.revokeObjectURL(url);resolve(null);return;}ctx.drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);resolve(c);};
      img.onerror=()=>{exportErrorRef.current='ページ画像の生成に失敗しました';URL.revokeObjectURL(url);resolve(null);};
      img.src=url;
    });
  };
  const renderSvgPng=async(mutate?:(clone:SVGSVGElement)=>void,scale?:number):Promise<Blob|null>=>{
    const canvas=await renderSvgCanvas(mutate,scale);
    if(!canvas)return null;
    return new Promise(resolve=>canvas.toBlob(b=>{if(!isNonEmptyBlob(b))exportErrorRef.current='PNGデータが空でした。出力倍率を下げて再試行してください';resolve(isNonEmptyBlob(b)?b:null);},'image/png'));
  };
  const renderCurrentPng=(scale?:number)=>renderSvgPng(undefined,scale);
  const exportCurrentPng=async(filename:string):Promise<boolean>=>{const blob=await renderCurrentPng();if(!blob)return false;download(blob,filename);return true;};
  // Layered ORA (OpenRaster) for post-editing in Krita: base art, bubble
  // bodies, and dialogue text as separate transparent layers.
  const exportOra=async()=>{
    fontEmbedFailuresRef.current.clear();
    const layers:{name:string;mutate:(clone:SVGSVGElement)=>void}[]=[
      {name:'文字',mutate:clone=>{clone.querySelectorAll('[data-layer="bubble"]').forEach(g=>{g.querySelectorAll(':scope > :not([data-layer="bubble-text"])').forEach(n=>n.remove());});clone.querySelectorAll(':scope > :not(defs):not([data-layer="bubble"])').forEach(n=>n.remove());}},
      {name:'吹き出し',mutate:clone=>{clone.querySelectorAll('[data-layer="bubble-text"]').forEach(n=>n.remove());clone.querySelectorAll(':scope > :not(defs):not([data-layer="bubble"])').forEach(n=>n.remove());}},
      {name:'効果線',mutate:clone=>{clone.querySelectorAll(':scope > :not(defs):not([data-layer="effect"])').forEach(n=>n.remove());}},
      {name:'コマ・画像',mutate:clone=>{clone.querySelectorAll('[data-layer="bubble"],[data-layer="effect"]').forEach(n=>n.remove());}},
    ];
    const entries:ZipEntry[]=[{name:'mimetype',data:new TextEncoder().encode('image/openraster')}];
    const stackLayers:string[]=[];
    for(let i=0;i<layers.length;i++){
      const blob=await renderSvgPng(layers[i].mutate);
      if(!blob){setNotice('ORA出力に失敗しました');return;}
      entries.push({name:`data/layer${i}.png`,data:new Uint8Array(await blob.arrayBuffer())});
      stackLayers.push(`<layer name="${layers[i].name}" src="data/layer${i}.png" x="0" y="0" opacity="1" visibility="visible"/>`);
    }
    const merged=await renderCurrentPng();
    if(merged)entries.push({name:'mergedimage.png',data:new Uint8Array(await merged.arrayBuffer())});
    const trimBleed=exportTrim?printSettings.bleed:0;const stack=`<?xml version="1.0" encoding="UTF-8"?><image version="0.0.1" w="${(pageSize.width-trimBleed*2)*exportScale}" h="${(pageSize.height-trimBleed*2)*exportScale}"><stack>${stackLayers.join('')}</stack></image>`;
    entries.push({name:'stack.xml',data:new TextEncoder().encode(stack)});
    download(createZip(entries),'manga-page.ora');
    const fontWarning=takeFontEmbedWarning();
    setNotice(fontWarning?`ORA（レイヤー付き）を出力しました。${fontWarning}`:'ORA（レイヤー付き）を出力しました');
  };
  const exportSvg=async()=>{
    fontEmbedFailuresRef.current.clear();
    const svgText=await buildExportSvg();
    if(!svgText){fontEmbedFailuresRef.current.clear();setNotice('SVG出力に失敗しました');return;}
    download(new Blob([svgText],{type:'image/svg+xml'}),'manga-page.svg');
    const fontWarning=takeFontEmbedWarning();
    setNotice(fontWarning?`SVGを出力しました。${fontWarning}`:'SVGを出力しました（フォント埋め込み済み）');
  };
  // Layered PSD with the same split as ORA, for Photoshop/Krita.
  const exportPsd=async()=>{
    fontEmbedFailuresRef.current.clear();
    const layers:{name:string;mutate:(clone:SVGSVGElement)=>void}[]=[
      {name:'文字',mutate:clone=>{clone.querySelectorAll('[data-layer="bubble"]').forEach(g=>{g.querySelectorAll(':scope > :not([data-layer="bubble-text"])').forEach(n=>n.remove());});clone.querySelectorAll(':scope > :not(defs):not([data-layer="bubble"])').forEach(n=>n.remove());}},
      {name:'吹き出し',mutate:clone=>{clone.querySelectorAll('[data-layer="bubble-text"]').forEach(n=>n.remove());clone.querySelectorAll(':scope > :not(defs):not([data-layer="bubble"])').forEach(n=>n.remove());}},
      {name:'効果線',mutate:clone=>{clone.querySelectorAll(':scope > :not(defs):not([data-layer="effect"])').forEach(n=>n.remove());}},
      {name:'コマ・画像',mutate:clone=>{clone.querySelectorAll('[data-layer="bubble"],[data-layer="effect"]').forEach(n=>n.remove());}},
    ];
    const psdLayers:{name:string;data:Uint8ClampedArray}[]=[];
    let width=0,height=0;
    for(const layer of layers){
      const canvas=await renderSvgCanvas(layer.mutate);
      const ctx=canvas?.getContext('2d');
      if(!canvas||!ctx){setNotice('PSD出力に失敗しました');return;}
      width=canvas.width;height=canvas.height;
      psdLayers.push({name:layer.name,data:ctx.getImageData(0,0,width,height).data});
    }
    const mergedCanvas=await renderSvgCanvas();
    const mergedCtx=mergedCanvas?.getContext('2d');
    if(!mergedCanvas||!mergedCtx){setNotice('PSD出力に失敗しました');return;}
    const psd=createPsd({width,height,layers:psdLayers,merged:mergedCtx.getImageData(0,0,width,height).data});
    download(new Blob([psd.buffer as ArrayBuffer],{type:'image/vnd.adobe.photoshop'}),'manga-page.psd');
    const fontWarning=takeFontEmbedWarning();
    setNotice(fontWarning?`PSD（レイヤー付き）を出力しました。${fontWarning}`:'PSD（レイヤー付き）を出力しました');
  };
  const exportPng=()=>{fontEmbedFailuresRef.current.clear();exportErrorRef.current='';exportCurrentPng('manga-page.png').then(ok=>{if(!ok){fontEmbedFailuresRef.current.clear();setNotice(exportErrorRef.current||'PNG出力に失敗しました');return;}const fontWarning=takeFontEmbedWarning();setNotice(fontWarning?`PNGを出力しました。${fontWarning}`:'PNGを出力しました');});};
  const [exportingAll,setExportingAll] = useState(false);
  const waitForPageRender=async(target:{page:{width:number;height:number}}):Promise<void>=>{
    const deadline=Date.now()+3000;
    for(;;){
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const vb=(svgRef.current?.getAttribute('viewBox')??'').split(/\s+/).map(Number);
      if(vb[2]===target.page.width&&vb[3]===target.page.height){
        try{await document.fonts.ready;}catch{/* font loading state only */}
        return;
      }
      if(Date.now()>deadline)return;
    }
  };
  const exportAllPng=async()=>{
    if(exportingAll||pages.length<2)return;
    fontEmbedFailuresRef.current.clear();exportErrorRef.current='';
    setExportingAll(true);
    const originalId=currentPageId;
    const entries:ZipEntry[]=[];let failures=0;
    try{
      for(let i=0;i<pages.length;i++){
        setCurrentPageId(pages[i].id);setSelected(null);setSelectedPanelId(null);
        await waitForPageRender(pages[i]);
        const blob=await renderCurrentPng();
        if(isNonEmptyBlob(blob))entries.push({name:`manga-page-${String(i+1).padStart(2,'0')}.png`,data:new Uint8Array(await blob.arrayBuffer())});
        else failures++;
      }
    }catch{
      failures++;
    }finally{
      setCurrentPageId(originalId);setExportingAll(false);
    }
    if(entries.length)download(createZip(entries),'manga-pages.zip');
    const fontWarning=takeFontEmbedWarning();
    const baseNotice=failures?`全ページPNG出力：${failures}ページ失敗しました${exportErrorRef.current?`（${exportErrorRef.current}）`:''}`:'全ページのPNGをZIPで出力しました';
    setNotice(fontWarning?`${baseNotice}。${fontWarning}`:baseNotice);
  };
  const bubble=bubbles.find(b=>b.id===selected),image=images.find(i=>i.id===selected),effect=effects.find(e=>e.id===selected);
  const bubbleTail=bubble?defaultTailMetrics(bubble):null;
  const shout=bubble?shoutRadii(bubble):null;
  const bubbleAdvice=bubble?bubbleDialogueAdvice(bubble,(()=>{const panel=bubble.panelId?panels.find(item=>item.id===bubble.panelId):undefined;return panel?displayBoundsOf(panel):null;})()):null;
  const updateBubble=(patch:Partial<Bubble>)=>{if(!bubble||bubble.locked)return;const geometry=patch.width!==undefined||patch.height!==undefined;commitElements({images,bubbles:bubbles.map(b=>{if(b.id!==bubble.id)return b;const next={...b,...patch};return geometry&&patch.tailX===undefined?preserveTailLengths(b,next):next;})});};
  const layers=layerEntries(images,bubbles,effects);
  const updateEffect=(patch:Partial<EffectItem>)=>{if(!effect||effect.locked)return;commitElements({images,bubbles,effects:effects.map(e=>e.id===effect.id?{...e,...patch}:e)});};
  const addEffect=(kind:EffectItem['kind'],panelId:string|null)=>{
    const panel=panelId?panels.find(item=>item.id===panelId):undefined;
    const bounds=panel?displayBoundsOf(panel):{left:pageSize.width*0.15,top:pageSize.height*0.2,width:pageSize.width*0.7,height:pageSize.height*0.45};
    const shrink=kind==='concentration'?0.78:1;const item:EffectItem={id:uid(),kind,x:bounds.left+bounds.width*(1-shrink)/2,y:bounds.top+bounds.height*(1-shrink)/2,width:bounds.width*shrink,height:bounds.height*shrink,panelId:panel?.id??null,color:'#111111',density:kind==='concentration'?44:20,innerRadius:0.68,angle:0,lineWidth:1.2,opacity:kind==='concentration'?0.18:0.15,seed:Math.random()};
    commitElements({images,bubbles,effects:[...effects,item]});
    setSelected(item.id);setSelectedPanelId(null);
    setNotice(`${EFFECT_LABELS[kind]}を追加しました。ドラッグで移動、ハンドルで大きさを変えられます`);
  };
  const assetUsage=assetUsageCounts(pages);
  const unusedAssetCount=assets.filter(asset=>!assetUsage.has(asset.id)).length;
  // A bubble that breaks out of its panel knocks the panel frame out where
  // the two overlap: the frame line never crosses a bubble body, whatever
  // the layer order or how transparent the bubble fill is. Frameless text
  // has no body to break the frame with, and a コマで切る bubble is clipped
  // to its panel on purpose, so neither knocks the frame out.
  const frameKnockoutBubbles=bubbles.filter(b=>!b.hidden&&!b.clipToPanel&&!(b.fill==='none'&&!(b.strokeWidth??3)));
  // Layer order is per panel: the panel frame (コマ枠) is one step in each
  // panel's stack, so a bubble steps bubble -> frame -> image inside its
  // own panel instead of swapping with other panels' layers invisibly.
  const canMoveLayer=(id:string,direction:'up'|'down')=>canMoveInGroup(images,bubbles,id,direction,effects);
  const moveLayer=(id:string,direction:'up'|'down')=>{const z=movedZInGroup(images,bubbles,id,direction,effects);if(z===null){setNotice(direction==='up'?'これ以上前面へ移動できません':'これ以上背面へ移動できません');return;}commitElements({images:images.map(i=>i.id===id?{...i,zIndex:z}:i),bubbles:bubbles.map(b=>b.id===id?{...b,zIndex:z}:b),effects:effects.map(e=>e.id===id?{...e,zIndex:z}:e)});setNotice(direction==='up'?'前面へ移動しました':'背面へ移動しました');};
  const moveLayerTo=(draggedId:string,targetId:string,before:boolean)=>{
    const z=reorderedZInGroup(images,bubbles,draggedId,targetId,before,effects);
    if(z===null){
      if(targetId!=='borders'&&layerPanelId(images,bubbles,draggedId,effects)!==layerPanelId(images,bubbles,targetId,effects))setNotice('レイヤーは同じコマ内でのみ並べ替えできます');
      return;
    }
    commitElements({images:images.map(i=>i.id===draggedId?{...i,zIndex:z}:i),bubbles:bubbles.map(b=>b.id===draggedId?{...b,zIndex:z}:b),effects:effects.map(e=>e.id===draggedId?{...e,zIndex:z}:e)});
    setNotice('レイヤーの順序を変更しました');
  };
  const setLayerFlag=(id:string,patch:{hidden?:boolean;locked?:boolean})=>{commitElements({images:images.map(i=>i.id===id?{...i,...patch}:i),bubbles:bubbles.map(b=>b.id===id?{...b,...patch}:b),effects:effects.map(e=>e.id===id?{...e,...patch}:e)});};
  const placeAsset=(asset:ImageAsset)=>{
    // Same target rule as single file add: the selected panel if one
    // is selected, otherwise the first empty panel in reading order.
    // With no empty panel the material stays unplaced instead of
    // landing loose on the page; dragging onto the gutter remains
    // the explicit way to place outside a panel.
    const panel=resolveEntryPanel(null);
    if(!panel){setNotice(`空きコマがないため「${asset.name}」を配置しませんでした（コマを選ぶとそこへ配置できます）`);return;}
    const item=itemForAsset(asset,panel,images);
    commitPlacedImages([item]);
    setNotice(`「${asset.name}」を${panelLabel(panel)}に配置しました${item.backgroundFixed?'（背景）':''}`);
  };
  const placeAssetAt=(asset:ImageAsset,panel:Panel|undefined,point:Point)=>{
    // Drag placement: the panel under the pointer (or loose on the
    // gutter/margin at the drop point). Same shared fit rule and
    // selection handoff as click placement, so pan/zoom/rotate start
    // from the property pane immediately.
    const item=itemForAsset(asset,panel,images,point);
    commitPlacedImages([item]);
    setNotice(panel?`「${asset.name}」を${panelLabel(panel)}に配置しました${item.backgroundFixed?'（背景）':''}`:`「${asset.name}」をコマ外に配置しました`);
  };
  const addAssetsOnly=async(files:FileList|File[])=>{
    const imageFiles=[...files].filter(file=>file.type.startsWith('image/')).sort((a,b)=>a.name.localeCompare(b.name,'ja',{numeric:true}));
    if(!imageFiles.length){setNotice('画像ファイルがありません');return;}
    try{const loaded:ImageAsset[]=[];for(const file of imageFiles)loaded.push(await loadAsset(file,true));
    setAssets(current=>[...current,...loaded]);setHasUserEdited(true);setNotice(`${loaded.length}枚を素材に追加しました`);}catch{setNotice('画像の読み込みに失敗しました');}
  };
  const placeAssetsInOrder=()=>{
    // Continue from material that is not placed anywhere yet, so running
    // this again after placing some by hand never duplicates the head of
    // the library into the next empty panels.
    const unused=unusedAssets(pages,assets);
    if(!unused.length){setNotice('未使用の素材がありません');return;}
    const occupied=new Set(images.map(i=>i.panelId));
    const empty=panelReadingOrder.filter(p=>!occupied.has(p.id));
    if(!empty.length){setNotice('空きコマがありません');return;}
    const targets=empty.slice(0,unused.length);
    const items:ImageItem[]=[];
    for(const [index,panel] of targets.entries()){
      items.push(itemForAsset(unused[index],panel,[...images,...items]));
    }
    commitPlacedImages(items);
    const remaining=unused.length-items.length;
    setNotice(`${items.length}枚を空きコマへ順に配置しました${remaining>0?`（未使用素材あと${remaining}枚）`:''}`);
  };
  const duplicateElement=(id:string)=>{
    const maxZ=Math.max(0,...images.map((i,index)=>effectiveZ('image',index,i.zIndex)),...bubbles.map((b,index)=>effectiveZ('bubble',index,b.zIndex)),...effects.map((e,index)=>effectiveZ('effect',index,e.zIndex)));
    const ef=effects.find(item=>item.id===id);
    if(ef){const copy:EffectItem={...ef,id:uid(),x:ef.x+24,y:ef.y+24,groupId:undefined,zIndex:maxZ+1};commitElements({images,bubbles,effects:[...effects,copy]});setSelected(copy.id);setSelectedPanelId(null);return;}
    const b=bubbles.find(item=>item.id===id);
    if(b){const copy:Bubble={...b,id:uid(),x:b.x+24,y:b.y+24,tailX:b.tailX+24,tailY:b.tailY+24,extraTails:(b.extraTails??[]).map(t=>({...t,x:t.x+24,y:t.y+24})),groupId:undefined,zIndex:maxZ+1};commitElements({images,bubbles:[...bubbles,copy]});setSelected(copy.id);setSelectedPanelId(null);return;}
    const im=images.find(item=>item.id===id);
    if(im){const copy:ImageItem={...im,id:uid(),x:im.x+24,y:im.y+24,groupId:undefined,zIndex:maxZ+1};commitElements({images:[...images,copy],bubbles});setSelected(copy.id);setSelectedPanelId(null);}
  };
  const copyElement=(id:string)=>{
    const ef=effects.find(item=>item.id===id);
    if(ef){clipboardRef.current={kind:'effect',data:JSON.parse(JSON.stringify(ef)) as EffectItem};setNotice('効果線をコピーしました');return;}
    const b=bubbles.find(item=>item.id===id);
    if(b){clipboardRef.current={kind:'bubble',data:JSON.parse(JSON.stringify(b)) as Bubble};setNotice('吹き出しをコピーしました');return;}
    const im=images.find(item=>item.id===id);
    if(im){clipboardRef.current={kind:'image',data:JSON.parse(JSON.stringify(im)) as ImageItem};setNotice('画像をコピーしました');}
  };
  const pasteElement=(at?:Point)=>{
    const clip=clipboardRef.current;if(!clip){setNotice('コピーされた要素がありません');return;}
    const maxZ=Math.max(0,...images.map((i,index)=>effectiveZ('image',index,i.zIndex)),...bubbles.map((b,index)=>effectiveZ('bubble',index,b.zIndex)),...effects.map((e,index)=>effectiveZ('effect',index,e.zIndex)));
    if(clip.kind==='effect'){const src=clip.data as EffectItem;const dx=at?at.x-(src.x+src.width/2):24;const dy=at?at.y-(src.y+src.height/2):24;const copy:EffectItem={...src,id:uid(),x:src.x+dx,y:src.y+dy,panelId:at?(panels.find(panel=>pointInPanel(panel,at))?.id??null):src.panelId,groupId:undefined,zIndex:maxZ+1};commitElements({images,bubbles,effects:[...effects,copy]});setSelected(copy.id);setSelectedPanelId(null);return;}
    if(clip.kind==='bubble'){const src=clip.data as Bubble;const dx=at?at.x-(src.x+src.width/2):24;const dy=at?at.y-(src.y+src.height/2):24;const copy:Bubble={...src,id:uid(),x:src.x+dx,y:src.y+dy,tailX:src.tailX+dx,tailY:src.tailY+dy,extraTails:(src.extraTails??[]).map(t=>({...t,x:t.x+dx,y:t.y+dy})),panelId:at?(panels.find(panel=>pointInPanel(panel,at))?.id??null):src.panelId,groupId:undefined,zIndex:maxZ+1};commitElements({images,bubbles:[...bubbles,copy]});setSelected(copy.id);setSelectedPanelId(null);return;}
    const src=clip.data as ImageItem;const dx=at?at.x-(src.x+src.width/2):24;const dy=at?at.y-(src.y+src.height/2):24;const copy:ImageItem={...src,id:uid(),x:src.x+dx,y:src.y+dy,groupId:undefined,zIndex:maxZ+1};commitElements({images:[...images,copy],bubbles});setSelected(copy.id);setSelectedPanelId(null);
  };
  const createBubbleAt=(p:Point,isText:boolean)=>{
    const b=makeBubble(p,isText);
    flushInlineEdit();commit({panels,images,bubbles:[...bubbles,b]});setSelected(b.id);setSelectedPanelId(null);setTool('select');setLeftTab(prev=>prev==='text'?'text':'layers');openFreshBubbleEditor(b);setNotice('そのまま文字を入力できます');
  };
  // Panel add: framed bubbles start in a reading-order corner at the
  // size the placeholder text needs, avoiding the panel image's focal
  // point (face/subject) and existing bubbles, tail pointing inward;
  // typing then grows them anchored to that corner. Frameless text
  // keeps the center start.
  const createBubbleInPanel=(panel:Panel,isText:boolean)=>{
    const bd=displayBoundsOf(panel);
    const made=makeBubble({x:bd.left+bd.width/2,y:bd.top+bd.height/2},isText);
    const existing=bubbles.filter(item=>item.panelId===panel.id&&!item.hidden);
    const cover=images.find(item=>item.panelId===panel.id&&!item.hidden&&(item.coverMode||item.backgroundFixed));
    const focalPoint=cover?{x:cover.x+(cover.focalX??deriveFocal(cover,bd).focalX)*cover.width,y:cover.y+(cover.focalY??deriveFocal(cover,bd).focalY)*cover.height}:null;
    const b=isText?centerBubbleInPanel({...made,panelId:panel.id},bd,existing.length):placeBubbleInPanel({...made,panelId:panel.id},bd,existing,undefined,focalPoint);
    const load=panelDialogueLoad(panel.id,bd,[...bubbles,b],panelAllocationArea(panel));
    flushInlineEdit();commit({panels,images,bubbles:[...bubbles,b]});setSelected(b.id);setSelectedPanelId(null);setTool('select');setLeftTab(prev=>prev==='text'?'text':'layers');openFreshBubbleEditor(b);
    setNotice(load.level==='dense'||load.level==='overloaded'
      ? 'このコマはセリフ量が多めです。入力できますが、コマを広げるか分ける候補です'
      : 'そのまま文字を入力できます');
  };
  // Explicit repair: re-seat this panel's framed bubbles in the
  // reading-order corners, leaving locked and frameless items alone.
  const repositionPanelBubbles=(panel:Panel)=>{
    const bd=displayBoundsOf(panel);
    const panelBubbles=bubbles.filter(item=>item.panelId===panel.id);
    const moved=repositionBubblesInPanel(panelBubbles,bd);
    const byId=new Map(moved.map(item=>[item.id,item]));
    commitElements({images,bubbles:bubbles.map(item=>byId.get(item.id)??item)});
    setNotice('吹き出しをコマの角へ寄せ直しました（元に戻すで戻せます）');
  };
  const createTitle=()=>{
    const bandPanel=panels.find(isTitleBandPanel);
    const b=titleBubble(pageSize,bandPanel?displayBoundsOf(bandPanel):null,bandPanel?.id??null);
    flushInlineEdit();commit({panels,images,bubbles:[...bubbles,b]});setSelected(b.id);setSelectedPanelId(null);setTool('select');setLeftTab(prev=>prev==='text'?'text':'layers');openFreshBubbleEditor(b);setNotice('タイトルを入力できます');
  };
  const nudgeSelected=(dx:number,dy:number)=>{
    if(!selected)return;
    const target=[...images,...bubbles,...effects].find(item=>item.id===selected);
    if(!target||target.locked)return;
    if(!nudgeSnapshotRef.current)nudgeSnapshotRef.current=snapshot();
    setImages(prev=>prev.map(i=>i.id===selected?{...i,x:i.x+dx,y:i.y+dy}:i));
    setBubbles(prev=>prev.map(b=>b.id===selected?{...b,x:b.x+dx,y:b.y+dy,tailX:b.tailX+dx,tailY:b.tailY+dy,extraTails:(b.extraTails??[]).map(t=>({...t,x:t.x+dx,y:t.y+dy}))}:b));
    setEffects(prev=>prev.map(e=>e.id===selected?{...e,x:e.x+dx,y:e.y+dy}:e));
  };
  const finishNudge=()=>{
    if(!nudgeSnapshotRef.current)return;
    const entry=nudgeSnapshotRef.current;nudgeSnapshotRef.current=null;
    setHistory(h=>[...h.slice(-49),entry]);setFuture([]);setHasUserEdited(true);
  };
  const groupWith=(aId:string,bId:string)=>{const groupId=[...images,...bubbles,...effects].find(i=>i.id===bId)?.groupId??uid();const apply=<T extends {id:string;groupId?:string}>(items:T[]):T[]=>items.map(i=>i.id===aId||i.id===bId?{...i,groupId}:i);commitElements({images:apply(images),bubbles:apply(bubbles),effects:apply(effects)});setNotice('グループ化しました');};
  const ungroup=(id:string)=>{const groupId=[...images,...bubbles,...effects].find(i=>i.id===id)?.groupId;if(!groupId)return;const clearAll=[...images,...bubbles,...effects].filter(i=>i.groupId===groupId).length<=2;const apply=<T extends {id:string;groupId?:string}>(items:T[]):T[]=>items.map(i=>i.id===id||(clearAll&&i.groupId===groupId)?{...i,groupId:undefined}:i);commitElements({images:apply(images),bubbles:apply(bubbles),effects:apply(effects)});setNotice('グループを解除しました');};
  const bubbleTextShift=(b:Bubble)=>{if(!b.clipToPanel||!b.panelId)return {x:0,y:0};const panel=panels.find(item=>item.id===b.panelId);if(!panel)return {x:0,y:0};const bd=displayBoundsOf(panel);const box=bubbleTextBox(b);const m=12;const dx=Math.max(bd.left+m-box.x,Math.min(bd.right-m-(box.x+box.width),0));const dy=Math.max(bd.top+m-box.y,Math.min(bd.bottom-m-(box.y+box.height),0));return {x:dx,y:dy};};
  const isFramelessText=(b:Bubble)=>b.fill==='none'&&!(b.strokeWidth??3);
  const bubbleGlyphs=(b:Bubble)=>layoutBubbleText({text:b.text,...bubbleTextBox(b),fontSize:b.fontSize,vertical:b.vertical,lineSpacing:b.lineSpacing,letterSpacing:b.letterSpacing,align:b.textAlign,arc:b.textArc});
  const glyphProps=(b:Bubble,glyph:ReturnType<typeof layoutBubbleText>[number],index=0)=>{
    // Trembling voice: each glyph sits slightly off its cell, fixed by
    // index so the shake never shimmers between renders.
    const tremble=b.strokeStyle==='wavy';
    const dx=tremble?Math.sin(index*12.9898)*b.fontSize*0.055:0;
    const dy=tremble?Math.cos(index*78.233)*b.fontSize*0.055:0;
    const parts:string[]=[];
    if(dx||dy)parts.push(`translate(${dx.toFixed(2)} ${dy.toFixed(2)})`);
    const glyphRot=(glyph.rotate??0)+(b.glyphRotation??0)+((b.glyphRotationJitter??0)*Math.sin(index*12.9898));if(glyphRot)parts.push(`rotate(${glyphRot.toFixed(2)} ${glyph.x} ${glyph.y})`);
    if(b.italic)parts.push(`translate(${glyph.x} ${glyph.y}) skewX(-12) translate(${-glyph.x} ${-glyph.y})`);
    return {x:glyph.x,y:glyph.y,textAnchor:'middle' as const,dominantBaseline:'middle' as const,fontSize:b.fontSize*(glyph.scale??1),fontFamily:glyphFontFamily(b.fontFamily,glyph.text),fontWeight:b.bold?700:500,transform:parts.length?parts.join(' '):undefined,paintOrder:'stroke' as const,strokeLinejoin:'round' as const,style:glyph.vertical?{writingMode:'vertical-rl' as const,textOrientation:'upright' as const,fontFeatureSettings:'"vert" 1, "vrt2" 1'}:undefined};
  };
  // Outlines render as their own passes behind every glyph fill, so a
  // thick white halo merges into one shape instead of each glyph's halo
  // eating into its neighbour's fill (枠なし縦書き).
  const renderBubbleGlyphs=(b:Bubble):ReactNode[]=>{
    const glyphs=bubbleGlyphs(b);
    const passes:ReactNode[]=[];
    if((b.textStroke2Width??0)>0)passes.push(...glyphs.map((glyph,index)=><text key={'outer-'+index} {...glyphProps(b,glyph,index)} fill={b.textStroke2Color??'#111111'} stroke={b.textStroke2Color??'#111111'} strokeWidth={(b.textStrokeWidth??0)+b.textStroke2Width!*2}>{glyph.text}</text>));
    if((b.textStrokeWidth??0)>0)passes.push(...glyphs.map((glyph,index)=><text key={'halo-'+index} {...glyphProps(b,glyph,index)} fill={b.textStrokeColor??'#ffffff'} stroke={b.textStrokeColor??'#ffffff'} strokeWidth={b.textStrokeWidth}>{glyph.text}</text>));
    passes.push(...glyphs.map((glyph,index)=><text key={index} {...glyphProps(b,glyph,index)} fill={b.textColor??'#111111'}>{glyph.text}</text>));
    return passes;
  };
  // Frameless text knocks the panel frame out around its halo, glyph by
  // glyph, the way a protruding bubble knocks it out around its outline.
  const renderFramelessKnockout=(b:Bubble)=>{
    const width=(b.textStrokeWidth??0)+(b.textStroke2Width??0)*2+6;
    return <g key={b.id} transform={`translate(${bubbleTextShift(b).x+(b.textOffsetX??0)} ${bubbleTextShift(b).y+(b.textOffsetY??0)})`}>{bubbleGlyphs(b).map((glyph,index)=><text key={index} {...glyphProps(b,glyph,index)} fill="#000000" stroke="#000000" strokeWidth={width}>{glyph.text}</text>)}</g>;
  };
  const layerLabel=(entry:{id:string;kind:string})=>{if(entry.kind==='borders')return 'コマ枠';if(entry.kind==='effect'){const ef=effects.find(e=>e.id===entry.id);return ef?EFFECT_LABELS[ef.kind]:'効果線';}if(entry.kind==='image'){const index=images.findIndex(i=>i.id===entry.id);const panel=panels.find(p=>p.id===images[index]?.panelId);return '画像'+(index+1)+(panel?'（'+panelLabel(panel)+'）':'');}const index=bubbles.findIndex(b=>b.id===entry.id);const text=bubbles[index]?stripRubyNotation(bubbles[index].text).replace(/\s+/g,'').slice(0,8):undefined;return text?'「'+text+'」':'吹き出し'+(index+1);};
  const updateImage=(key:keyof ImageItem,value:number)=>{if(!image||image.locked)return;const next=images.map(i=>{if(i.id!==image.id)return i;if(key==='width'||key==='height'){const bounds=imageBounds(i);const covering=bounds&&i.rotation===0&&coversBounds(i,bounds);if(i.keepAspectRatio!==false){const factor=(key==='width'?value/i.width:value/i.height);if(!(factor>0))return i;if(covering)return {...i,...zoomAtPoint(i,{x:i.x+i.width/2,y:i.y+i.height/2},factor,bounds)};return {...i,width:i.width*factor,height:i.height*factor};}if(covering&&bounds)return {...i,[key]:Math.max(value,key==='width'?bounds.width:bounds.height)};}return {...i,[key]:value};});commitElements({images:next,bubbles});};
  const updateImageAspect=(enabled:boolean)=>{if(!image||image.locked)return;commitElements({images:images.map(i=>i.id===image.id?{...i,keepAspectRatio:enabled}:i),bubbles});};
  const updateImagePanel=(panelId:string)=>{if(!image||image.locked)return;commitElements({images:images.map(i=>i.id===image.id?{...i,panelId:panelId||null,backgroundFixed:panelId?i.backgroundFixed:undefined}:i),bubbles});};
  const toggleBackgroundFixed=()=>{
    if(!image||!image.panelId||image.locked)return;
    if(image.backgroundFixed){commitElements({images:images.map(i=>i.id===image.id?{...i,backgroundFixed:undefined}:i),bubbles});setNotice('背景固定を解除しました');return;}
    const panel=panels.find(p=>p.id===image.panelId);if(!panel)return;
    const siblings=images.filter(i=>i.panelId===image.panelId&&i.id!==image.id);
    const minZ=siblings.length?Math.min(...siblings.map(sib=>effectiveZ('image',images.indexOf(sib),sib.zIndex))):0;
    commitElements({images:images.map(i=>i.id===image.id?{...i,...coverFit(i.width/i.height,displayBoundsOf(panel)),rotation:0,coverMode:true,backgroundFixed:true,zIndex:minZ-1}:i),bubbles});
    setNotice('コマ背景として固定しました（選択中はパンとズームで調節できます）');
  };
  const alignPanelImage=(position:SpritePosition)=>{
    if(!image||!image.panelId||image.locked)return;
    const panel=panels.find(p=>p.id===image.panelId);if(!panel)return;
    const bounds=displayBoundsOf(panel);
    const grounded=groundedPlacement(image.width/image.height,bounds);
    const x=position==='left'?bounds.left:position==='right'?bounds.right-grounded.width:grounded.x;
    commitElements({images:images.map(i=>i.id===image.id?{...i,x,y:grounded.y,width:grounded.width,height:grounded.height,coverMode:false}:i),bubbles});
    setNotice(position==='left'?'コマの左に配置しました':position==='right'?'コマの右に配置しました':'コマの中央に配置しました');
  };
  const fitImage=(mode:'cover'|'contain')=>{if(!image||image.locked)return;const bounds=imageBounds(image);if(!bounds)return;const aspect=image.width/image.height;const placement=mode==='cover'?coverFit(aspect,bounds):containFit(aspect,bounds);commitElements({images:images.map(i=>i.id===image.id?{...i,...placement,rotation:0,coverMode:mode==='cover'}:i),bubbles});setNotice(mode==='cover'?'画像をコマに合わせました':'画像全体を表示しました');};
  const toggleImageFlip=()=>{if(!image||image.locked)return;commitElements({images:images.map(i=>i.id===image.id?{...i,flipX:!i.flipX}:i),bubbles});setNotice('画像を左右反転しました');};
  const duplicateImagePlacement=()=>{if(!image||image.locked)return;const occupied=new Set(images.map(i=>i.panelId));const target=panelReadingOrder.find(p=>!occupied.has(p.id));const copy=target?{...image,id:uid(),panelId:target.id,...coverFit(image.width/image.height,displayBoundsOf(target)),rotation:0,coverMode:true}:{...image,id:uid(),panelId:null};commit({panels,images:[...images,copy],bubbles});setSelected(copy.id);setNotice(target?panelLabel(target)+' に同じ画像を配置しました':'空きコマがないため複製しました。配置先のコマを選んでください');};
  const selectedPanel=panels.find(p=>p.id===selectedPanelId);
  // Active panel: the selected panel itself, or the panel owning the selected element.
  // Display-only guidance of parent/child relation; selection state stays as-is.
  const activePanelId=selectedPanelId??image?.panelId??null;
  // Panels are named by manga reading order (top row first, right to left)
  // so labels match what the user sees instead of raw IDs.
  const panelReadingOrder=readingOrderPanels(panels);
  const inspectZoom=preview&&inspect.small?zoom*0.35:zoom;
  // Staged guide for a fresh page: panel layout -> image -> bubble.
  // Each step checks itself off from the page contents and the guide
  // disappears once all three exist (or when dismissed).
  const [guideDismissed,setGuideDismissed]=useState(false);
  const guideSteps=[
    {label:'コマ割り',done:panels.length>1||images.length>0},
    {label:'画像',done:images.length>0},
    {label:'吹き出し',done:bubbles.length>0},
  ];
  const guideStep=guideSteps.findIndex(step=>!step.done);
  const showGuide=!preview&&!guideDismissed&&guideStep>=0;
  const panelArea=currentPage.page.panelArea;
  const setPanelArea=(area:PanelArea|undefined)=>{updateCurrentPage(p=>({page:{...p.page,panelArea:area?clampPanelArea(area,pageSize):undefined}}));setHasUserEdited(true);};
  const fitToPanelArea=(area:PanelArea)=>{const next=fitPanelsToArea(currentPage,clampPanelArea(area,pageSize));setHistory(h=>[...h.slice(-49),snapshot()]);setFuture([]);setPanels(next.panels);setTopology(buildPanelTopology(next.panels,pageSize).topology);setImages(next.images);setBubbles(next.bubbles);setEffects(next.effects);setPanelArea(area);setNotice('コマを領域に合わせました（元に戻すで戻せます）');};
  const mergeWithNeighbor=(edgeId:string)=>{
    const order=readingOrderPanels(panels);
    const edge=topology.edges.find(e=>e.id===edgeId);
    if(!edge)return;
    const faceIds=edge.halfEdgeIds.map(id=>topology.halfEdges.find(h=>h.id===id)?.faceId);
    const panelIds=faceIds.map(fid=>topology.faces.find(f=>f.id===fid)?.panelId).filter((id):id is string=>Boolean(id));
    const keptId=order.find(p=>panelIds.includes(p.id))?.id;
    const result=mergeTopologyEdge(topology,edgeId,keptId);
    if(!result){setNotice('この仕切り線は消せませんでした（消すとコマの形が成り立たない位置です）');return;}
    const nextPanels=topologyToPanels(result.topology,5,panels);
    const mergedPanel=nextPanels.find(p=>p.id===result.keptPanelId);
    if(!mergedPanel)return;
    const mergedBounds=gutter>0?panelDisplayBounds(result.topology,mergedPanel.id,gutter):panelBounds(mergedPanel.points);
    const keptHasBackground=images.some(img=>img.panelId===result.keptPanelId&&img.backgroundFixed);
    const nextImages=images.map(img=>{
      if(img.panelId!==result.keptPanelId&&img.panelId!==result.removedPanelId)return img;
      const oldPanel=panels.find(p=>p.id===img.panelId);
      const demote=keptHasBackground&&img.panelId===result.removedPanelId&&img.backgroundFixed?{backgroundFixed:undefined}:{};
      if(!oldPanel)return {...img,...demote,panelId:result.keptPanelId};
      return {...remapImageToBounds(img,displayBoundsOf(oldPanel),mergedBounds),...demote,panelId:result.keptPanelId};
    });
    const nextBubbles=remapBubblesForPanelChange(bubbles,panels,topology,nextPanels,result.topology,new Map([[result.removedPanelId,result.keptPanelId]]));
    setHistory(h=>[...h.slice(-49),snapshot()]);setFuture([]);setTopology(result.topology);setPanels(nextPanels);setImages(nextImages);setBubbles(nextBubbles);setHasUserEdited(true);
    setSelectedEdgeId(null);
    setSelectedPanelId(result.keptPanelId);
    setNotice('コマを結合しました（元に戻すで戻せます）');
  };
  const selectDividerEdge=(edgeId:string)=>{setSelectedEdgeId(edgeId);setSelected(null);setSelectedPanelId(null);};
  const activeEdge=!selected&&!selectedPanelId&&selectedEdgeId?topology.edges.find(ed=>ed.id===selectedEdgeId&&ed.kind==='panel-border')??null:null;
  const removeSelectedEdge=()=>{if(!activeEdge)return;mergeWithNeighbor(activeEdge.id);};
  const edgeChip=!preview&&tool==='select'&&activeEdge?(()=>{
    const a=topology.vertices.find(v=>v.id===activeEdge.startVertexId),b=topology.vertices.find(v=>v.id===activeEdge.endVertexId);
    if(!a||!b)return null;
    const mx=(a.x+b.x)/2,my=(a.y+b.y)/2;
    return <div className="floating-minibar edge-minibar" role="toolbar" aria-label="仕切り線の操作" style={{left:Math.max(4,Math.min(pageSize.width*zoom-170,mx*zoom-70)),top:my*zoom>=50?my*zoom-46:my*zoom+8}} onPointerDown={e=>e.stopPropagation()}><button aria-label="この仕切り線を消す" title="この仕切り線を消す（Delete）" onClick={removeSelectedEdge}><Trash2 size={14}/> この線を消す</button><button aria-label="仕切り線の選択を解除" title="選択を解除（Esc）" onClick={()=>setSelectedEdgeId(null)}><X size={14}/></button></div>;
  })():null;
  const panelLabel=(panel:Panel)=>{const index=panelReadingOrder.findIndex(p=>p.id===panel.id);const b=panelBounds(panel.points);const cx=b.left+b.width/2,cy=b.top+b.height/2;const col=cx<pageSize.width/3?'左':cx>pageSize.width*2/3?'右':'中央';const row=cy<pageSize.height/3?'上':cy>pageSize.height*2/3?'下':'中';return `コマ${index+1}（${row}${col==='中央'?'':col}）`;};
  // Dialogue allocation proposal for the selected panel. The title
  // band is excluded; every other panel's suggested page share comes
  // from its dialogue amount, not from its current size.
  const allocationSuggestions=suggestPanelAllocations(
    panelReadingOrder.filter(panel=>!isTitleBandPanel(panel)).map(panel=>({panelId:panel.id,bounds:displayBoundsOf(panel),area:panelAllocationArea(panel)})),
    bubbles,
  );
  const selectedAllocation=selectedPanel?allocationSuggestions.find(item=>item.panelId===selectedPanel.id):undefined;
  const selectedPanelLoad=selectedPanel?panelDialogueLoad(selectedPanel.id,displayBoundsOf(selectedPanel),bubbles,panelAllocationArea(selectedPanel)):null;
  const selectedPanelMovableBubbles=selectedPanel?bubbles.filter(item=>item.panelId===selectedPanel.id&&!item.hidden&&!item.locked&&!(item.fill==='none'&&!(item.strokeWidth??3))).length:0;
  // Context strip actions: immediate verbs for the current selection only.
  // Value editing (numbers, colors, sliders) stays in the property pane;
  // see docs/CONTEXT_UI_DESIGN.md for the audit behind that split.
  const startInlineEdit=()=>{if(!bubble||bubble.locked)return;flushInlineEdit();inlineSnapshotRef.current=snapshot();inlineSelectAllRef.current=false;setEditingBubble(bubble.id);};
  const addBubbleTail=()=>{if(!bubble||bubble.locked||(bubble.extraTails??[]).length>=3)return;const cx=bubble.x+bubble.width/2,cy=bubble.y+bubble.height/2;const angle=Math.atan2(bubble.tailY-cy,bubble.tailX-cx)+Math.PI;const r=Math.min(bubble.width,bubble.height)/2+42;updateBubble({extraTails:[...(bubble.extraTails??[]),{x:cx+Math.cos(angle)*r,y:cy+Math.sin(angle)*r}]});};
  const stripItem=bubble??image??effect;
  const imagePanel=image?.panelId?panels.find(p=>p.id===image.panelId):undefined;
  const commonStripActions=stripItem&&selected?<>
    <span className="strip-sep"/>
    <button className="strip-btn" aria-label="前面へ" title="前面へ (])" disabled={!canMoveLayer(selected,'up')} onClick={()=>moveLayer(selected,'up')}><BringToFront size={15}/><span className="strip-btn-label">前面へ</span></button>
    <button className="strip-btn" aria-label="背面へ" title="背面へ ([)" disabled={!canMoveLayer(selected,'down')} onClick={()=>moveLayer(selected,'down')}><SendToBack size={15}/><span className="strip-btn-label">背面へ</span></button>
    <button className="strip-btn" aria-label="複製" title="複製 (Ctrl+D)" onClick={()=>duplicateElement(selected)}><Copy size={15}/><span className="strip-btn-label">複製</span></button>
    <button className="strip-btn" aria-label={stripItem.locked?'ロック解除':'ロック'} title={stripItem.locked?'ロック解除':'ロック'} aria-pressed={!!stripItem.locked} onClick={()=>setLayerFlag(selected,{locked:!stripItem.locked})}>{stripItem.locked?<Unlock size={15}/>:<Lock size={15}/>}<span className="strip-btn-label">{stripItem.locked?'解除':'ロック'}</span></button>
    <button className="strip-btn" aria-label={stripItem.hidden?'表示する':'非表示にする'} title={stripItem.hidden?'表示する':'非表示にする'} aria-pressed={!!stripItem.hidden} onClick={()=>setLayerFlag(selected,{hidden:!stripItem.hidden})}>{stripItem.hidden?<Eye size={15}/>:<EyeOff size={15}/>}<span className="strip-btn-label">{stripItem.hidden?'表示':'非表示'}</span></button>
    <button className="strip-btn danger" aria-label="削除" title={stripItem.locked?'ロック中は削除できません':'削除 (Delete)'} disabled={!!stripItem.locked} onClick={remove}><Trash2 size={15}/><span className="strip-btn-label">削除</span></button>
  </>:null;
  const deselectStripButton=<button className="strip-btn icon-only" aria-label="選択解除" title="選択解除 (Esc)" onClick={()=>{setSelected(null);setSelectedPanelId(null);}}><X size={15}/></button>;
  const miniBounds=bubble??image??effect??(selectedPanel?(()=>{const b=panelBounds(selectedPanel.points);return {x:b.left,y:b.top,width:b.width,height:b.height};})():null);
  const bubbleKinds=[['oval','丸'],['rounded','角丸'],['rect','四角'],['cloud','雲'],['shout','叫び'],['hex','六角']] as const;
  const floatingMiniBar=!preview&&tool==='select'&&miniBounds&&(stripItem||selectedPanel)?<div className="floating-minibar" role="toolbar" aria-label="選択物のミニバー" style={{left:Math.max(4,Math.min(pageSize.width*zoom-340,miniBounds.x*zoom)),top:miniBounds.y*zoom>=50?miniBounds.y*zoom-46:(miniBounds.y+miniBounds.height)*zoom+8}} onPointerDown={e=>e.stopPropagation()}>
    {bubble&&<><select aria-label="ミニバー 形状" value={bubble.kind} disabled={!!bubble.locked} onChange={e=>updateBubble({kind:e.target.value as Bubble['kind']})}>{bubbleKinds.map(([k,label])=><option key={k} value={k}>{label}</option>)}</select>
    <button aria-label="ミニバー 文字を小さく" disabled={!!bubble.locked} onClick={()=>updateBubble({fontSize:Math.max(10,bubble.fontSize-2)})}>A-</button>
    <span className="minibar-value" aria-label="ミニバー 文字サイズ">{bubble.fontSize}</span>
    <button aria-label="ミニバー 文字を大きく" disabled={!!bubble.locked} onClick={()=>updateBubble({fontSize:Math.min(96,bubble.fontSize+2)})}>A+</button></>}
    {stripItem&&selected&&<><button aria-label="ミニバー 複製" onClick={()=>duplicateElement(selected)}>複製</button>
    <button aria-label="ミニバー 前面へ" disabled={!canMoveLayer(selected,'up')} onClick={()=>moveLayer(selected,'up')}>前面</button>
    <button aria-label="ミニバー 背面へ" disabled={!canMoveLayer(selected,'down')} onClick={()=>moveLayer(selected,'down')}>背面</button>
    <button aria-label="ミニバー 削除" className="danger" disabled={!!stripItem.locked} onClick={remove}>削除</button></>}
    {selectedPanel&&!stripItem&&<><button aria-label="ミニバー 画像を追加" onClick={()=>{pendingPanelIdRef.current=selectedPanel.id;imageRef.current?.click();}}>画像</button>
    <button aria-label="ミニバー 吹き出しを追加" onClick={()=>createBubbleInPanel(selectedPanel,false)}>吹き出し</button>
    <button aria-label="ミニバー 分割" onClick={()=>{setTool('split');setNotice('コマの上をドラッグすると、その線で分割します');}}>分割</button></>}
  </div>:null;
  let presetPreviewId=0;
  const presetTargetPanels=pendingPreset?readingOrderPanels(presetPanels(pendingPreset,pageSize,()=>`preset-preview-${presetPreviewId++}`)):[];
  const presetImages=images.filter(item=>item.panelId!==null);
  return <div className={preview?'app-shell preview-mode':'app-shell'} onPointerDown={e=>{if(exportMenuOpen&&!(e.target as HTMLElement).closest('.export-menu-wrap'))setExportMenuOpen(false);}}>
    <header className="topbar"><div className="brand"><div className="brand-mark">M</div><div><strong>Manga Page Editor</strong></div></div><div className="top-actions">
      <button onClick={undo} disabled={!history.length} title="元に戻す"><Undo2 size={16}/></button><button onClick={redo} disabled={!future.length} title="やり直す"><Redo2 size={16}/></button><button onClick={()=>projectRef.current?.click()} title="開く" aria-label="開く"><FolderOpen size={16}/><span className="top-btn-label">開く</span></button><button onClick={save} title="保存" aria-label="保存"><ArrowDownToLine size={16}/><span className="top-btn-label">保存</span></button><button aria-pressed={preview} onClick={()=>{const next=!preview;setPreview(next);if(next){setContextMenu(null);flushInlineEdit();setEditingBubble(null);requestAnimationFrame(()=>fitZoom(pageSize));}}}>{preview?'編集に戻る':'プレビュー'}</button><span className="export-menu-wrap"><button className="primary" title={`前回の設定（${exportScale}x）で出力`} onClick={()=>exportPng()}><FileImage size={16}/> PNG出力</button><button aria-label="出力設定" aria-expanded={exportMenuOpen} onClick={()=>setExportMenuOpen(v=>!v)}>▾</button>{exportMenuOpen&&<div className="export-menu" role="menu"><span className="export-menu-label">出力サイズ</span>{[1,2,3,4].map(scale=><button key={scale} role="menuitemradio" aria-checked={exportScale===scale} className={exportScale===scale?'export-size chosen':'export-size'} onClick={()=>setExportScale(scale)}><span>{scale}x</span><small>{(pageSize.width-(exportTrim?printSettings.bleed*2:0))*scale}×{(pageSize.height-(exportTrim?printSettings.bleed*2:0))*scale}px</small></button>)}<label className="check-row export-white"><input type="checkbox" checked={exportWhiteBg} onChange={e=>setExportWhiteBg(e.target.checked)}/> 背景を白にする</label><label className="check-row export-white"><input type="checkbox" checked={exportTrim} disabled={printSettings.bleed<=0} onChange={e=>setExportTrim(e.target.checked)}/> 裁ち落とし位置で切り取る（仕上がりサイズ）</label><p className="hint">4xはB5印刷350dpi相当以上です</p><button className="primary export-run" onClick={()=>{setExportMenuOpen(false);exportPng();}}>このページを出力</button><button className="export-run" onClick={()=>{setExportMenuOpen(false);void exportOra();}}>ORA（レイヤー付き）で出力</button><button className="export-run" onClick={()=>{setExportMenuOpen(false);void exportPsd();}}>PSD（レイヤー付き）で出力</button><button className="export-run" onClick={()=>{setExportMenuOpen(false);void exportSvg();}}>SVGで出力</button>{pages.length>1&&<button className="export-run" disabled={exportingAll} onClick={()=>{setExportMenuOpen(false);exportAllPng();}}>全ページを出力（ZIP）</button>}</div>}</span>
    </div></header>
    {preview&&<div className="inspect-bar" role="toolbar" aria-label="検品プレビュー"><span className="inspect-bar-label">検品</span>{([['order','読み順'],['small','縮小'],['gray','グレースケール'],['silent','無言版'],['area','面積率']] as const).map(([key,label])=><button key={key} aria-pressed={inspect[key]} className={inspect[key]?'inspect-toggle on':'inspect-toggle'} onClick={()=>setInspect(v=>({...v,[key]:!v[key]}))}>{label}</button>)}<span className="inspect-bar-note">表示のみ・出力には影響しません</span></div>}
    {contextMenu&&<div className="context-menu" role="menu" style={{left:contextMenu.x,top:contextMenu.y}}>
      {contextMenu.targetId?<>
        <button onClick={()=>{duplicateElement(contextMenu.targetId!);setContextMenu(null);}}>複製 (Ctrl+D)</button>
        <button onClick={()=>{copyElement(contextMenu.targetId!);setContextMenu(null);}}>コピー (Ctrl+C)</button>
        <button disabled={!canMoveLayer(contextMenu.targetId!,'up')} onClick={()=>{moveLayer(contextMenu.targetId!,'up');setContextMenu(null);}}>前面へ (]){!canMoveLayer(contextMenu.targetId!,'up')?'（最前面）':''}</button>
        <button disabled={!canMoveLayer(contextMenu.targetId!,'down')} onClick={()=>{moveLayer(contextMenu.targetId!,'down');setContextMenu(null);}}>背面へ ([){!canMoveLayer(contextMenu.targetId!,'down')?'（最背面）':''}</button>
        <button onClick={()=>{const item=[...images,...bubbles].find(i=>i.id===contextMenu.targetId);setLayerFlag(contextMenu.targetId!,{locked:!item?.locked});setContextMenu(null);}}>{[...images,...bubbles].find(i=>i.id===contextMenu.targetId)?.locked?'ロック解除':'ロック'}</button>
        <button onClick={()=>{const item=[...images,...bubbles].find(i=>i.id===contextMenu.targetId);setLayerFlag(contextMenu.targetId!,{hidden:!item?.hidden});setContextMenu(null);}}>{[...images,...bubbles].find(i=>i.id===contextMenu.targetId)?.hidden?'表示する':'非表示にする'}</button>
        <button className="danger" onClick={()=>{setSelected(contextMenu.targetId);setContextMenu(null);setTimeout(remove,0);}}>削除 (Delete)</button>
      </>:contextMenu.panelId?<>
        <button onClick={()=>{pendingPanelIdRef.current=contextMenu.panelId;setContextMenu(null);imageRef.current?.click();}}>このコマに画像を追加</button>
        {panelNeighbors(topology,contextMenu.panelId).map(neighbor=>{const target=panels.find(p=>p.id===neighbor.panelId);return target?<button key={neighbor.edgeId} onClick={()=>{setSelectedPanelId(contextMenu.panelId);setContextMenu(null);mergeWithNeighbor(neighbor.edgeId);}}>{panelLabel(target)}と結合</button>:null;})}
        <button onClick={()=>{createBubbleAt({x:contextMenu.pageX,y:contextMenu.pageY},false);setContextMenu(null);}}>吹き出しを追加</button>
        <button onClick={()=>{createBubbleAt({x:contextMenu.pageX,y:contextMenu.pageY},true);setContextMenu(null);}}>テキストを追加</button>
        {clipboardRef.current&&<button onClick={()=>{pasteElement({x:contextMenu.pageX,y:contextMenu.pageY});setContextMenu(null);}}>ここに貼り付け (Ctrl+V)</button>}
        <button onClick={()=>{setLeftTab('presets');setContextMenu(null);}}>コマ割りプリセット</button>
      </>:<>
        <button onClick={()=>{createBubbleAt({x:contextMenu.pageX,y:contextMenu.pageY},false);setContextMenu(null);}}>吹き出しを追加</button>
        <button onClick={()=>{createBubbleAt({x:contextMenu.pageX,y:contextMenu.pageY},true);setContextMenu(null);}}>テキストを追加</button>
        {clipboardRef.current&&<button onClick={()=>{pasteElement({x:contextMenu.pageX,y:contextMenu.pageY});setContextMenu(null);}}>ここに貼り付け (Ctrl+V)</button>}
        <button onClick={()=>{setLeftTab('presets');setContextMenu(null);}}>コマ割りプリセット</button>
      </>}
    </div>}
      {!preview&&autosaveAlert&&<div className="recovery-banner autosave-alert" role="alert"><span>{autosaveAlert}</span><button className="primary" onClick={save}>今すぐ保存</button><button onClick={()=>setAutosaveAlert(null)}>閉じる</button></div>}
      {!preview&&!recoveryDismissed&&recoveryRecord&&(recoveryCorrupted?<div className="recovery-banner" role="alert"><span>自動保存データが破損しているため復元できません。</span><button onClick={discardRecovery}>破棄して新規作成</button></div>:<div className="recovery-banner" role="alert"><span>前回の自動保存データがあります。作業を続けますか？</span><button className="primary" onClick={restoreRecovery}>復元する</button><button onClick={discardRecovery}>破棄して新規作成</button><button onClick={()=>setRecoveryDismissed(true)}>あとで</button></div>)}
    <div className="workspace">
      {!preview&&<aside className="left-rail">
          <button className={leftTab==='layers'?'left-tab active':'left-tab'} aria-label="タブ レイヤー" title="レイヤー" onClick={()=>setLeftTab(leftTab==='layers'?null:'layers')}><Layers size={18}/><span>レイヤー</span></button>
          <button className={leftTab==='assets'?'left-tab active':'left-tab'} aria-label="タブ 素材" title="素材" onClick={()=>setLeftTab(leftTab==='assets'?null:'assets')}><ImageIcon size={18}/><span>素材</span></button>
          <button className={leftTab==='presets'?'left-tab active':'left-tab'} aria-label="タブ コマ割り" title="コマ割り (P)" onClick={()=>setLeftTab(leftTab==='presets'?null:'presets')}><LayoutGrid size={18}/><span>コマ割り</span></button>
          <button className={leftTab==='pages'?'left-tab active':'left-tab'} aria-label="タブ ページ" title="ページ" onClick={()=>setLeftTab(leftTab==='pages'?null:'pages')}><Files size={18}/><span>ページ</span></button>
          <button className={leftTab==='text'?'left-tab active':'left-tab'} aria-label="タブ テキスト" title="テキスト" onClick={()=>setLeftTab('text')}><MessageCircle size={18}/><span>テキスト</span></button>
          <div className="rail-spacer"/>
        </aside>}
        {!preview&&leftTab&&<aside key={leftTab} className="left-panel">
          <div className="left-panel-head"><span>{leftTab==='presets'?'コマ割り':leftTab==='pages'?'ページ':leftTab==='layers'?'レイヤー':leftTab==='assets'?'素材':leftTab==='text'?'テキスト':''}</span><button className="mini-button" aria-label="パネルを閉じる" onClick={()=>setLeftTab(null)}>×</button></div>
          <div className="left-panel-body">
          {leftTab==='text'&&<div className="panel-settings">
        <section className="property-section bubble-catalog-section"><div className="bubble-catalog">
          <span className="bubble-catalog-group">基本</span>
          <button aria-label="テキストのみ" title="枠なし縦書き（白フチ）" className={tool==='text'?'bubble-choice selected':'bubble-choice'} onClick={()=>{setTool('text');setNotice('クリックした位置に枠なし縦書きを作成します');}}><svg className="bubble-preview" viewBox="0 0 100 92">{[['枠',66,22],['な',66,48],['し',66,74],['縦',34,22],['書',34,48],['き',34,74]].map(([ch,x,y])=><text key={ch as string} x={x as number} y={y as number} textAnchor="middle" dominantBaseline="middle" fontSize="23" fontWeight="700" fontFamily="'Kiwi Maru',sans-serif" fill="#17191d" stroke="#ffffff" strokeWidth="7" paintOrder="stroke" strokeLinejoin="round">{ch}</text>)}</svg><span className="bubble-catalog-label">枠なし縦書き</span></button>
          <button aria-label="タイトル" title="ページ上部中央にタイトルを作成" className="bubble-choice" onClick={createTitle}><svg className="bubble-preview" viewBox="0 0 100 92"><text x="50" y="40" textAnchor="middle" dominantBaseline="middle" fontSize="21" fontWeight="700" fontFamily="'Kiwi Maru',sans-serif" fill="#17191d">タイトル</text><text x="50" y="66" textAnchor="middle" dominantBaseline="middle" fontSize="11" fontFamily="'Kiwi Maru',sans-serif" fill="#5a6270">〜サブタイトル〜</text></svg><span className="bubble-catalog-label">タイトル</span></button>
          {BUBBLE_CATALOG.map((item,index)=>{
            const {bubble:preview,viewBox,textSize}=catalogPreview(item);
            const header=index>0&&item.group!==BUBBLE_CATALOG[index-1].group?<span key={item.group} className="bubble-catalog-group">{item.group}</span>:null;
            return <Fragment key={item.name}>{header}<button aria-label={item.name} title={item.name} className={(tool==='bubble'&&pendingBubble.name===item.name?'bubble-choice selected':'bubble-choice')} onClick={()=>{setPendingBubble(item);setTool('bubble');setNotice(`クリックした位置に「${item.name}」を作成します`);}}><svg className="bubble-preview" viewBox={viewBox}>{item.preset?.doubleFrame&&<path d={bubbleDoubleFramePath(preview,5)} fill="none" stroke="#dfe5ee" strokeWidth="1.9" strokeLinejoin="round"/>}<path d={bubbleOutlinePath(preview)} fill="#fff" stroke="#17191d" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap={item.preset?.strokeStyle==='dotted'?'round':undefined} strokeDasharray={item.preset?.strokeStyle==='dotted'?'0.1 3.2':undefined}/>{item.preset?.thoughtTail&&thoughtTailCircles(preview).map((circle,index)=><circle key={index} cx={circle.x} cy={circle.y} r={circle.r} fill="#fff" stroke="#17191d" strokeWidth="2"/>)}<text x={preview.width/2} y={preview.height/2+textSize*0.36} textAnchor="middle" fontSize={textSize} fontWeight="700" fontFamily="'Kiwi Maru',sans-serif" fill="#17191d">文字</text></svg><span className="bubble-catalog-label">{item.name}</span></button></Fragment>;
          })}
        </div></section>
        <section className="property-section"><label>配置</label><label className="check-row"><input type="checkbox" checked={bubbleInside} onChange={e=>setBubbleInside(e.target.checked)}/> コマ内に収める</label></section><p className="hint">配置するとそのまま文字を入力できます（Esc／外側クリックで終了）。Bキーで前回と同じ種類を続けて置けます</p>
        </div>}
        {leftTab==='presets'&&<div className="panel-settings">
        <section className="property-section"><button className={tool==='split'?'action-button toggle-on':'action-button'} aria-label="コマ分割" aria-pressed={tool==='split'} title="コマ分割 (C)" onClick={()=>setTool(tool==='split'?'select':'split')}><Scissors size={15}/> コマ分割</button><p className="hint">コマの上をドラッグすると、その線で分割します</p></section>
        <section className="property-section"><label>コマ間</label><div className="setting-row">
          <div className={gutter===0?'dimmed':undefined}><SplitButton label="コマ間の色" circle description="コマとコマの間の帯と、ページ余白の色です。コマの中には塗られません。「透明」にするとPNG出力でも透明になります。" value={background} noneValue="transparent" noneLabel="透明" open={openSplit==='mat'} onToggle={()=>setOpenSplit(openSplit==='mat'?null:'mat')} onChange={value=>{updateBackground(value);setOpenSplit(null);}}/></div>
          <div className="size-field"><NumberField ariaLabel="コマ間の幅" min={0} max={100} step={1} value={gutter} onCommit={v=>changeGutter(v)}/><span className="unit">px</span></div>
        </div></section>
        <section className="property-section"><label>枠線</label><div className="setting-row">
          <div><SplitButton label="枠線の色（全コマ共通）" circle description="全コマ共通の枠線の色です。透明を選ぶと枠線なしになります。1つのコマだけ変えたい場合は、そのコマを選択してください。" value={panelBorder.visible?panelBorder.color:'transparent'} noneValue="transparent" noneLabel="透明（枠線なし）" open={openSplit==='frame'} onToggle={()=>setOpenSplit(openSplit==='frame'?null:'frame')} onChange={value=>{if(value==='transparent')updatePageBorder({visible:false});else updatePageBorder({color:value,visible:true});setOpenSplit(null);}}/></div>
          <div className="field-row"><label>仕切り線（内側）</label><span className="style-control"><input type="range" aria-label="仕切り線の太さスライダー" min="0" max={BORDER_WIDTH_MAX} step="0.5" value={panelBorder.visible?panelBorder.width:0} onChange={e=>{const v=clampBorderWidth(Number(e.target.value));updatePageBorder({width:v===0?panelBorder.width:v,visible:v>0});}}/><NumberField ariaLabel="コマ枠線の太さ" min={0} max={BORDER_WIDTH_MAX} step={0.5} value={panelBorder.visible?panelBorder.width:0} onCommit={v=>updatePageBorder({width:v===0?panelBorder.width:clampBorderWidth(v),visible:v>0})}/><span className="unit">px</span></span></div>
          <div className="field-row"><label>外枠（外周）</label><span className="style-control"><input type="range" aria-label="外枠の太さスライダー" min="0" max={BORDER_WIDTH_MAX} step="0.5" value={panelBorder.outerWidth} onChange={e=>updatePageBorder({outerWidth:clampBorderWidth(Number(e.target.value))})}/><NumberField ariaLabel="外枠の太さ" min={0} max={BORDER_WIDTH_MAX} step={0.5} value={panelBorder.outerWidth} onCommit={v=>updatePageBorder({outerWidth:clampBorderWidth(v)})}/><span className="unit">px</span></span></div>
          <p className="hint">内側の仕切り線と外周の外枠は別々に調整できます。コマ間の溝があってもなくても、内側は仕切り線、外周は外枠の太さで揃います。</p>
        </div></section>
        <section className="property-section"><label>コマ背景色</label><div className="pane-color-rows">
          <SplitButton label="コマ内の背景色（全コマ共通）" circle description="各コマの内側、画像の後ろに敷く色です。「なし」だと透明になります。1つのコマだけ変えたい場合は、そのコマを選択してください。" value={panelBorder.fill==='tone'?'#c9ced6':panelBorder.fill} noneValue="none" noneLabel="なし（透明）" open={openSplit==='fill'} onToggle={()=>setOpenSplit(openSplit==='fill'?null:'fill')} onChange={value=>{updatePageBorder({fill:value});setOpenSplit(null);}}/><button className={panelBorder.fill==='tone'?'action-button toggle-on':'action-button'} onClick={()=>updatePageBorder({fill:panelBorder.fill==='tone'?'none':'tone'})}>トーン（ドット）</button>
        </div></section>
        <section className="property-section"><label>プリセット</label><div className="preset-drawer">{pendingPreset?<div className="preset-confirm"><span>「{pendingPreset.name}」を適用すると現在のコマ割りが変わります。吹き出しは位置を保ちます。{presetImages.length>0?'画像ごとの移動先を確認・変更してから適用してください。':'コマに紐づいた画像はないため、画像割当ての確認は不要です。'}</span>{presetImages.length>0&&<div className="preset-image-mappings"><div className="preset-map-overview"><svg viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} role="img" aria-label="新しいコマの番号と配置" className="preset-map-svg">{presetTargetPanels.map((panel,index)=>{const center=panel.points.reduce((sum,point)=>({x:sum.x+point.x/panel.points.length,y:sum.y+point.y/panel.points.length}),{x:0,y:0});return <g key={panel.id}><polygon points={panel.points.map(point=>`${point.x},${point.y}`).join(' ')} fill="#dfe6ee" stroke="#3a414c" strokeWidth={Math.max(pageSize.width,pageSize.height)/180}/><text x={center.x} y={center.y} textAnchor="middle" dominantBaseline="middle" fill="#222831" fontSize={Math.max(pageSize.width,pageSize.height)/32} fontWeight="700">{index+1}</text></g>;})}</svg><small>番号は割当て先の識別用です</small></div><div className="preset-image-map-list"><strong>画像ごとの移動先</strong><p>最初の候補は従来の対応順です。必要に応じて画像ごとに変更できます。</p>{presetImages.map(item=>{const sourcePanel=panels.find(panel=>panel.id===item.panelId);const targetIndex=presetImageAssignments[item.id]??null;const source=assets.find(asset=>asset.id===item.assetId)?.src??item.src;return <div className="preset-image-row" key={item.id}>{source?<img className="preset-image-thumb" src={source} alt=""/>:<span className="preset-image-thumb empty"/>}<span className="preset-image-name"><strong>{item.name}</strong><small>{sourcePanel?panelLabel(sourcePanel):'元コマ不明'}</small></span><select aria-label={`${item.name}の移動先`} value={targetIndex===null?'none':String(targetIndex)} onChange={event=>setPresetImageAssignments(previous=>({...previous,[item.id]:event.target.value==='none'?null:Number(event.target.value)}))}><option value="none">コマ外（マスクなし）</option>{presetTargetPanels.map((_panel,index)=><option key={index} value={index}>{`新しいコマ ${index+1}`}</option>)}</select></div>;})}</div></div>}<div className="preset-confirm-actions"><button className="primary" onClick={()=>applyPreset(pendingPreset)}>適用する</button><button onClick={()=>{setPendingPreset(null);setPresetImageAssignments({});}}>キャンセル</button></div></div>:<>{(()=>{const frequentNames=['上下2分割','上下3分割','2×2','上1・下2','左右2分割'];const frequent=frequentNames.map(name=>PANEL_PRESETS.find(preset=>preset.name===name)).filter((preset):preset is PanelPreset=>!!preset);const rest=PANEL_PRESETS.filter(preset=>!frequentNames.includes(preset.name));const item=(preset:PanelPreset)=>(<button key={preset.id} className="preset-item" onClick={()=>requestPreset(preset)} aria-label={`プリセット ${preset.name}`}><svg viewBox="0 0 75 100" className="preset-thumb" aria-hidden="true">{preset.panels.map((panel,i)=><polygon key={i} points={panel.points.map(([x,y])=>`${x*75},${y*100}`).join(' ')} fill="#dfe6ee" stroke="#3a414c" strokeWidth={2}/>)}</svg><span>{preset.name}</span></button>);return <><div className="preset-category"><span className="preset-category-name">よく使う</span><div className="preset-grid">{frequent.map(item)}</div></div><button type="button" className="action-button preset-toggle" aria-expanded={presetsExpanded} onClick={()=>setPresetsExpanded(v=>!v)}>{presetsExpanded?'その他のプリセットを閉じる':`その他のプリセット（${rest.length}件）を開く`}</button>{presetsExpanded&&[...new Set(rest.map(preset=>preset.category))].map(category=>(<div className="preset-category" key={category}><span className="preset-category-name">{category}</span><div className="preset-grid">{rest.filter(preset=>preset.category===category).map(item)}</div></div>))}</>;})()}</>}</div><label className="check-row"><input type="checkbox" checked={frameHalo} onChange={e=>setFrameHalo(e.target.checked)}/> 白い枠線の下地を表示</label><label className="check-row"><input type="checkbox" checked={skipPresetConfirm} onChange={e=>setSkipPresetConfirm(e.target.checked)}/> 割当て確認を省略してすぐ適用</label><p className="hint">現在のコマ割り全体を置き換えます</p></section></div>}{leftTab==='pages'&&<div className="pages-tab"><div className="pages-tab-head"><span className="crumb">ページ {String(currentPageIndex+1).padStart(2,'0')} / {pages.length}</span><span className="canvas-meta">{pageSize.width} × {pageSize.height} px</span></div><section className="page-dims"><div className="page-dims-head"><span>ページ寸法</span><span className="canvas-meta">{pageSize.width} × {pageSize.height} px</span></div>
          <div className="page-preset-grid">{PAGE_PRESETS.map(preset=>{const scale=30/Math.max(preset.width,preset.height);const active=preset.width===pageSize.width&&preset.height===pageSize.height;return <button key={preset.label} type="button" className={active?'page-preset-chip active':'page-preset-chip'} aria-label={`ページサイズ ${preset.label}`} aria-pressed={active} onClick={()=>resizePage({width:preset.width,height:preset.height})}><span className="page-preset-shape" style={{width:Math.max(10,Math.round(preset.width*scale)),height:Math.max(10,Math.round(preset.height*scale))}}/><span className="page-preset-label">{preset.label}</span><small>{preset.width}×{preset.height}</small></button>;})}</div>
          <div className="page-custom-row"><span className="page-custom-label">カスタム</span><NumberField ariaLabel="ページ幅" min={PAGE_SIZE_MIN} max={PAGE_SIZE_MAX} value={customSize.width} onCommit={value=>applyPageDimension('width',value)}/><span className="page-custom-x">×</span><NumberField ariaLabel="ページ高さ" min={PAGE_SIZE_MIN} max={PAGE_SIZE_MAX} value={customSize.height} onCommit={value=>applyPageDimension('height',value)}/><button type="button" className="action-button page-swap" aria-label="縦横入替" title="縦横入替" onClick={()=>resizePage({width:pageSize.height,height:pageSize.width})}>⇄</button></div>
          <p className="hint">プリセットは押すとすぐ反映されます。カスタムは数値を入れて Enter で反映されます。</p>
        </section>
        <section className="property-section"><label>自動保存</label>
          <p className="hint">現在の保存先スロット：{autosaveSlotId}。外部投入は別スロットに入るため、メインの自動保存は上書きされません。復元すると復元前の状態が履歴に残ります。</p>
          {autosaveSlots.map(slot=><div className="field-row" key={slot.slotId}><span>{slot.slotId}{slot.slotId===autosaveSlotId?'（保存先）':''}{slot.label?`（${slot.label}）`:''} {new Date(slot.savedAt).toLocaleString('ja-JP')}</span><span className="style-control"><button className="action-button" aria-label={`スロット ${slot.slotId} を復元`} onClick={()=>{loadAutosave(slot.slotId).then(record=>{if(record)restoreAutosaveRecord(record,slot.slotId);else setNotice('自動保存データがありません');}).catch(()=>setNotice('自動保存データを読み取れませんでした'));}}>復元</button>{slot.slotId!==autosaveSlotId&&<button className="action-button" aria-label={`保存先をスロット ${slot.slotId} に切り替え`} onClick={()=>switchAutosaveSlot(slot.slotId)}>保存先にする</button>}<button className={confirmDeleteSlotId===slot.slotId?'action-button danger-arm':'action-button'} aria-label={`スロット ${slot.slotId} を削除`} onClick={()=>deleteAutosaveSlot(slot.slotId)}>{confirmDeleteSlotId===slot.slotId?'本当に削除？':'削除'}</button></span></div>)}
          <div className="field-row"><input aria-label="新しいスロット名" placeholder="新しいスロット名（英小文字・数字・-）" value={newSlotName} onChange={e=>setNewSlotName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')createAutosaveSlot();}}/><button className="action-button" onClick={createAutosaveSlot}>スロットを作って保存先にする</button></div>
          {autosaveHistory.length>0&&<><p className="hint">履歴（最大10件）</p>{autosaveHistory.map(entry=><div className="field-row" key={entry.historyId}><span>{entry.label??'自動保存'} {new Date(entry.savedAt).toLocaleString('ja-JP')}</span><span className="style-control"><button className="action-button" aria-label={`履歴 ${entry.label??''} を復元`} onClick={()=>restoreAutosaveRecord(entry)}>復元</button><button className={confirmDeleteHistoryId===entry.historyId?'action-button danger-arm':'action-button'} aria-label={`履歴 ${entry.label??''} を削除`} onClick={()=>deleteHistoryEntry(entry.historyId)}>{confirmDeleteHistoryId===entry.historyId?'本当に削除？':'削除'}</button></span></div>)}</>}
        </section><section className="property-section"><label>コマ割り領域</label>
          <p className="hint">領域だけ先に決めて、コマは後から合わせられます。外側にタイトルなどを置けます。境界線をクリックして選び、Deleteキー（または「この線を消す」）で分割を削除（結合）できます。ダブルクリックでも消せます。</p>
          {panelArea?<>
            <div className="field-grid">{([['x','左'],['y','上'],['width','幅'],['height','高さ']] as const).map(([k,label])=><div className="field-row" key={k}><label>{label}</label><NumberField ariaLabel={`領域の${label}`} min={k==='width'||k==='height'?80:0} value={Math.round(panelArea[k])} onCommit={v=>setPanelArea({...panelArea,[k]:v})}/></div>)}</div>
            <div className="button-grid">
              <button className="action-button" onClick={()=>fitToPanelArea(panelArea)}>コマを領域に合わせる</button>
              <button className="action-button" onClick={()=>{fitToPanelArea({x:0,y:0,width:pageSize.width,height:pageSize.height});setPanelArea(undefined);}}>全面に戻す</button>
            </div>
          </>:<div className="button-grid">
            <button className="action-button" onClick={()=>{const b=panelsBounds(panels);setPanelArea(b);}}>今のコマ範囲を領域にする</button>
            <button className="action-button" onClick={()=>fitToPanelArea({x:24,y:140,width:pageSize.width-48,height:pageSize.height-164})}>上にタイトル帯を作る</button>
          </div>}
        </section><div className="page-tab-options"><label className="check-row"><input type="checkbox" checked={currentPage.page.pageNumber===true} onChange={e=>{const v=e.target.checked;setPages(prev=>prev.map(pg=>({...pg,page:{...pg.page,pageNumber:v||undefined}})));setHasUserEdited(true);}}/> ページ番号（ノンブル）</label><label className="check-row"><input type="checkbox" checked={showGuides} onChange={e=>setShowGuides(e.target.checked)}/> 印刷ガイド（裁ち落とし・安全領域）</label><div className="field-row"><label>塗り足し幅</label><span className="style-control"><input type="number" aria-label="塗り足し幅" min="0" max="200" step="1" value={printSettings.bleed} onChange={e=>{const bleed=Math.max(0,Math.min(200,Number(e.target.value)||0));setPages(prev=>prev.map(pg=>({...pg,page:{...pg.page,print:{bleed,safe:pg.page.print?.safe??26}}})));setHasUserEdited(true);}}/><span className="range-value">px</span></span></div><div className="field-row"><label>安全領域幅</label><span className="style-control"><input type="number" aria-label="安全領域幅" min="0" max="400" step="1" value={printSettings.safe} onChange={e=>{const safe=Math.max(0,Math.min(400,Number(e.target.value)||0));setPages(prev=>prev.map(pg=>({...pg,page:{...pg.page,print:{bleed:pg.page.print?.bleed??12,safe}}})));setHasUserEdited(true);}}/><span className="range-value">px</span></span></div><p className="hint">ページ寸法は塗り足し込みです。赤い線が仕上がり（裁ち落とし位置）、青い線の内側が安全領域です。</p><label className="check-row"><input type="checkbox" checked={spreadView} onChange={e=>setSpreadView(e.target.checked)}/> 見開き表示</label></div><div className={spreadView?'page-list spread':'page-list'}>{pages.map((pg,i)=>(<button key={pg.id} className={pg.id===currentPageId?'page-thumb active':'page-thumb'} onClick={()=>switchPage(pg.id)} aria-label={`ページ${i+1}へ移動`}><svg viewBox={`0 0 ${pg.page.width} ${pg.page.height}`} className="page-thumb-svg" aria-hidden="true"><rect width={pg.page.width} height={pg.page.height} fill={pg.page.background==='transparent'?'#ffffff':pg.page.background}/>{pg.panels.map(panel=><path key={panel.id} d={pointsToPath(pg.topology&&(pg.page.panelBorder?.gutter??0)>0?panelDisplayPolygon(pg.topology,panel.id,pg.page.panelBorder!.gutter):panel.points)} fill="#dfe6ee" stroke="#3a414c" strokeWidth={Math.max(pg.page.width,pg.page.height)/100}/>)}{pg.images.filter(image=>!image.hidden).map(image=>{const src=assets.find(asset=>asset.id===image.assetId)?.src??image.src;return src?<image key={image.id} href={src} x={image.x} y={image.y} width={image.width} height={image.height} preserveAspectRatio="xMidYMid slice" opacity={image.opacity}/>:<rect key={image.id} x={image.x} y={image.y} width={image.width} height={image.height} fill="#7fb2e5" opacity={.75}/>;})}{pg.bubbles.filter(bubble=>!bubble.hidden).map(bubble=><path key={bubble.id} d={bubbleOutlinePath(bubble)} fill={bubble.fill??'#ffffff'} stroke="#3a414c" strokeWidth={Math.max(pg.page.width,pg.page.height)/220}/>)}</svg><span>{i+1}</span></button>))}</div><div className="page-strip-actions"><button onClick={applyLayoutToAllPages} disabled={pages.length<2}>コマ割り・画像群を全ページへ適用</button><button onClick={addPage}>ページ追加</button><button onClick={duplicateCurrentPage}>複製</button><button onClick={deleteCurrentPage} disabled={pages.length<=1} className={confirmDeletePageId===currentPageId?'danger-arm':undefined}>{confirmDeletePageId===currentPageId?'本当に削除？':'削除'}</button><button onClick={()=>moveCurrentPage(-1)} disabled={currentPageIndex===0} aria-label="ページを前へ">←</button><button onClick={()=>moveCurrentPage(1)} disabled={currentPageIndex===pages.length-1} aria-label="ページを後へ">→</button></div>
</div>}
          {leftTab==='assets'&&<div className="assets-tab">
            <div className="button-grid"><button className="action-button" onClick={()=>{pendingPanelIdRef.current=null;imageRef.current?.click();}}>画像を追加</button><button className="action-button" onClick={()=>folderRef.current?.click()}>フォルダから素材へ</button></div><p className="hint">「画像を追加」は選択中のコマ（未選択なら読み順で最初の空きコマ）に配置し、素材にも残ります。空きコマがない場合は素材だけに残ります。「フォルダから素材へ」は配置せず素材だけに取り込みます。</p>
            <button className="action-button" disabled={!unusedAssetCount} onClick={placeAssetsInOrder}>未使用素材を空きコマへ順に配置{unusedAssetCount>0?`（${unusedAssetCount}）`:''}</button>
            {assets.length===0?<p className="hint">画像やフォルダから素材を登録すると、クリックやドラッグでコマへ配置できます。未配置の素材も保存・自動保存に残ります。</p>:<>
              <p className="hint">クリックで推奨先へ、ドラッグで好きなコマやコマ間へ配置できます。</p>
              <input className="asset-search" type="search" aria-label="素材を検索" placeholder="ファイル名で検索" value={assetQuery} onChange={e=>setAssetQuery(e.target.value)}/>
              <label className="check-row"><input type="checkbox" checked={assetUnusedOnly} onChange={e=>setAssetUnusedOnly(e.target.checked)}/> 未使用のみ表示</label>
              {(()=>{const visible=assets.filter(asset=>(!assetQuery||asset.name.toLowerCase().includes(assetQuery.toLowerCase()))&&(!assetUnusedOnly||!assetUsage.has(asset.id)));return visible.length?<div className="asset-grid">{visible.map(asset=>{const used=assetUsage.get(asset.id)??0;return <button key={asset.id} className={`${used?'asset-item':'asset-item unused'}${assetDrag?.assetId===asset.id?' dragging':''}`} draggable onDragStart={e=>{e.dataTransfer.setData(ASSET_DRAG_MIME,asset.id);e.dataTransfer.effectAllowed='copy';const thumb=e.currentTarget.querySelector('img');if(thumb&&e.dataTransfer.setDragImage)e.dataTransfer.setDragImage(thumb,thumb.clientWidth/2,thumb.clientHeight/2);setAssetDrag({assetId:asset.id,panelId:null,point:null,insidePage:false});}} onDragEnd={()=>setAssetDrag(null)} onClick={()=>placeAsset(asset)} aria-label={`素材 ${asset.name} を配置`} title={`${asset.name}（${used?`配置${used}`:'未使用'}）クリックで配置、ドラッグで好きなコマへ`}><img src={asset.src} alt="" draggable={false}/><span>{asset.name}</span><span className="asset-meta">{asset.width}×{asset.height}・{used?`配置${used}`:'未使用'}{asset.hasAlpha?'・透過':''}</span></button>;})}</div>:<p className="hint">条件に合う素材がありません</p>;})()}
            </>}
          </div>}
          {leftTab==='layers'&&<><section className="property-section layers-section">{groupingId&&<p className="hint">グループにする相手のレイヤー名を押してください</p>}<div className="layer-list">{(()=>{
          const renderRow=(entry:(typeof layers)[number],groupKey:string)=>{
            // The frame row sits at its true position in each panel's stack:
            // rows above it render in front of the frame, rows below behind.
            if(entry.kind==='borders')return <div className="layer-row layer-row-borders" key={`borders-${groupKey}`} onDragOver={e=>{if(dragLayerRef.current)e.preventDefault();}} onDrop={e=>{e.preventDefault();const draggedId=dragLayerRef.current;dragLayerRef.current=null;if(!draggedId)return;const rect=(e.currentTarget as HTMLElement).getBoundingClientRect();const before=e.clientY<rect.top+rect.height/2;moveLayerTo(draggedId,'borders',before);}}><span className="layer-type layer-type-borders">枠</span><span className="layer-name">コマ枠</span><button className="layer-btn" onClick={()=>setPanelBorder({...panelBorder,visible:!panelBorder.visible})}>{panelBorder.visible?'非表示':'表示'}</button></div>;
            const item=[...images,...bubbles,...effects].find(i=>i.id===entry.id)!;
            const isFront=!canMoveLayer(entry.id,'up');
            const isBack=!canMoveLayer(entry.id,'down');
            return <div className={`layer-row ${selected===entry.id?'selected':''} ${groupingId&&groupingId!==entry.id?'group-target':''}`} key={entry.id} tabIndex={0} role="button" aria-label={`レイヤー ${layerLabel(entry)}（Alt+上下キーで並び替え）`} aria-pressed={selected===entry.id} onKeyDown={e=>{if(e.altKey&&e.key==='ArrowUp'){e.preventDefault();moveLayer(entry.id,'up');}else if(e.altKey&&e.key==='ArrowDown'){e.preventDefault();moveLayer(entry.id,'down');}else if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(entry.id);}}} draggable onDragStart={e=>{dragLayerRef.current=entry.id;e.dataTransfer.effectAllowed='move';}} onDragOver={e=>{if(dragLayerRef.current&&dragLayerRef.current!==entry.id)e.preventDefault();}} onDrop={e=>{e.preventDefault();const draggedId=dragLayerRef.current;dragLayerRef.current=null;if(!draggedId||draggedId===entry.id)return;const rect=(e.currentTarget as HTMLElement).getBoundingClientRect();const before=e.clientY<rect.top+rect.height/2;moveLayerTo(draggedId,entry.id,before);}} onClick={e=>{if((e.target as HTMLElement).closest('.layer-btn'))return;if(groupingId&&groupingId!==entry.id){groupWith(groupingId,entry.id);setGroupingId(null);}else setSelected(entry.id);}}><span className={`layer-type layer-type-${entry.kind}`}>{entry.kind==='bubble'?<MessageCircle size={13}/>:entry.kind==='effect'?<Scissors size={13}/>:<ImageIcon size={13}/>}{entry.kind==='bubble'?'吹':entry.kind==='effect'?'効':'絵'}</span><span className="layer-name">{layerLabel(entry)}{item.groupId?'（グループ）':''}</span><div className="layer-btns"><button className={isFront?'layer-btn layer-arrow layer-arrow-end':'layer-btn layer-arrow'} aria-label="前面へ" title={isFront?'最前面です':'前面へ'} disabled={isFront} onClick={()=>moveLayer(entry.id,'up')}>↑</button><button className={isBack?'layer-btn layer-arrow layer-arrow-end':'layer-btn layer-arrow'} aria-label="背面へ" title={isBack?'最背面です':'背面へ'} disabled={isBack} onClick={()=>moveLayer(entry.id,'down')}>↓</button><button className="layer-btn" onClick={()=>setLayerFlag(entry.id,{hidden:!item.hidden})} aria-label={item.hidden?'表示':'非表示'}>{item.hidden?<EyeOff size={13}/>:<Eye size={13}/>}</button><button className="layer-btn" onClick={()=>setLayerFlag(entry.id,{locked:!item.locked})} aria-label={item.locked?'解除':'ロック'}>{item.locked?<Lock size={13}/>:<Unlock size={13}/>}</button>{item.groupId?<button className="layer-btn" onClick={()=>ungroup(entry.id)}>グループ解除</button>:<button className="layer-btn" onClick={()=>setGroupingId(groupingId===entry.id?null:entry.id)}>{groupingId===entry.id?'中止':'グループ化'}</button>}</div></div>;
          };
          const stackRows=(panelId:string|null)=>{const stack=[...groupLayerEntries(images,bubbles,panelId,effects)].reverse();return stack.some(entry=>entry.kind!=='borders')?stack:[];};
          const panelGroups=panelReadingOrder.map(panel=>({panel,entries:stackRows(panel.id)}));
          const looseEntries=stackRows(null);
          return <>
            {panelGroups.map(({panel,entries})=><div key={panel.id} className="layer-group"><div className={`layer-group-head ${selectedPanelId===panel.id?'selected':activePanelId===panel.id?'active-parent':''}`} onClick={()=>{setSelectedPanelId(panel.id);setSelected(null);}}><button className="layer-btn" aria-label="折りたたみ" onClick={e=>{e.stopPropagation();setCollapsedPanels(prev=>{const next=new Set(prev);if(next.has(panel.id))next.delete(panel.id);else next.add(panel.id);return next;});}}>{collapsedPanels.has(panel.id)?'▸':'▾'}</button><span className="layer-name">{panelLabel(panel)}</span><button className="layer-btn layer-add" aria-label={`${panelLabel(panel)}に画像を追加`} onClick={e=>{e.stopPropagation();setSelectedPanelId(panel.id);setSelected(null);pendingPanelIdRef.current=panel.id;imageRef.current?.click();}}>+</button></div>{!collapsedPanels.has(panel.id)&&entries.map(entry=>renderRow(entry,panel.id))}</div>)}
            {looseEntries.length>0&&<div className="layer-group"><div className="layer-group-head"><span className="layer-name">コマ外</span></div>{looseEntries.map(entry=>renderRow(entry,'loose'))}</div>}
          </>;
        })()}</div></section></>}
          </div>
        </aside>}
      <main className="canvas-area">
        {!preview&&<div className="context-strip" role="toolbar" aria-label="選択対象の操作">
          {tool!=='select'?<>
            <span className="strip-guide" role="status">{tool==='image'?'画像を入れるコマをクリックしてください':tool==='split'?'コマの上をドラッグすると、その線で分割します':tool==='text'?'配置する場所をクリックしてください（枠なし縦書き・Escでキャンセル）':`配置する場所をクリックしてください（「${pendingBubble.name}」・Escでキャンセル）`}</span>
            <span className="strip-spacer"/>
            <button className="strip-btn" aria-label="ツールをキャンセル" title="キャンセル (Esc)" onClick={()=>setTool('select')}><X size={15}/><span className="strip-btn-label">キャンセル</span></button>
          </>:bubble?<>
            <span className="strip-target" title="ドラッグでページ・コマ・他要素に吸着します（Altで解除）">{isFramelessText(bubble)?'テキスト':'吹き出し'}{bubble.locked?'（ロック中）':''}</span>
            <button className="strip-btn primary" aria-label="文字を編集" title="文字を編集（ダブルクリックでも可）" disabled={!!bubble.locked} onClick={startInlineEdit}><Pencil size={15}/><span className="strip-btn-label">文字を編集</span></button>
            <button className="strip-btn" aria-label="トゲを追加" title={(bubble.extraTails??[]).length>=3?'トゲは追加3本までです':'トゲを追加'} disabled={!!bubble.locked||(bubble.extraTails??[]).length>=3} onClick={addBubbleTail}><MessageCircle size={15}/><span className="strip-btn-label">トゲを追加</span></button>
            {commonStripActions}
            <span className="strip-spacer"/>
            {deselectStripButton}
          </>:image?<>
            <span className="strip-target" title="ドラッグでページ・コマ・他要素に吸着します（Altで解除）">画像{imagePanel?`（${panelLabel(imagePanel)}）`:'（コマ外）'}{image.locked?'（ロック中）':''}</span>
            <button className="strip-btn" aria-label="コマに合わせる" title={image.panelId?'コマに合わせる（cover）':'コマ内の画像だけ使えます'} disabled={!image.panelId||!!image.locked} onClick={()=>fitImage('cover')}><Expand size={15}/><span className="strip-btn-label">コマに合わせる</span></button>
            <button className="strip-btn" aria-label="コマ内に収める" title={image.panelId?'コマ内に収める（全体表示）':'コマ内の画像だけ使えます'} disabled={!image.panelId||!!image.locked} onClick={()=>fitImage('contain')}><Shrink size={15}/><span className="strip-btn-label">コマ内に収める</span></button>
            <button className="strip-btn" aria-label="左右反転" title="左右反転" aria-pressed={!!image.flipX} disabled={!!image.locked} onClick={toggleImageFlip}><FlipHorizontal2 size={15}/><span className="strip-btn-label">左右反転</span></button>
            <button className="strip-btn" aria-label="画像を差し替え" title="画像を差し替え" disabled={!!image.locked} onClick={()=>{replaceModeRef.current='frame';replaceRef.current?.click();}}><Replace size={15}/><span className="strip-btn-label">差し替え</span></button>
            {commonStripActions}
            <span className="strip-spacer"/>
            {deselectStripButton}
          </>:effect?<>
            <span className="strip-target" title="ドラッグでページ・コマ・他要素に吸着します（Altで解除）">{EFFECT_LABELS[effect.kind]}{effect.locked?'（ロック中）':''}</span>
            <button className="strip-btn" aria-label="線の並びを変える" title="線の並びをランダムに変える" disabled={!!effect.locked} onClick={()=>updateEffect({seed:Math.random()})}><span className="strip-btn-label">並びを変える</span></button>
            {commonStripActions}
            <span className="strip-spacer"/>
            {deselectStripButton}
          </>:selectedPanel?<>
            <span className="strip-target">{panelLabel(selectedPanel)}</span>
            <button className="strip-btn primary" aria-label="このコマに画像を追加" title="このコマに画像を追加" onClick={()=>{pendingPanelIdRef.current=selectedPanel.id;imageRef.current?.click();}}><ImagePlus size={15}/><span className="strip-btn-label">画像を追加</span></button>
            <button className="strip-btn" aria-label="このコマに吹き出しを追加" title="コマ中央付近に吹き出しを追加" onClick={()=>createBubbleInPanel(selectedPanel,false)}><MessageCircle size={15}/><span className="strip-btn-label">吹き出し</span></button>
            <button className="strip-btn" aria-label="このコマにテキストを追加" title="コマ中央付近に枠なし縦書きを追加" onClick={()=>createBubbleInPanel(selectedPanel,true)}><Type size={15}/><span className="strip-btn-label">テキスト</span></button>
            <button className="strip-btn" aria-label="このコマを分割" title="このコマを分割（ドラッグで分割線）" onClick={()=>{setTool('split');setNotice('コマの上をドラッグすると、その線で分割します');}}><Scissors size={15}/><span className="strip-btn-label">分割</span></button>
            <button className="strip-btn" aria-label="このコマに集中線を追加" title="このコマに集中線を追加" onClick={()=>addEffect('concentration',selectedPanel.id)}><span className="strip-btn-label">集中線</span></button>
            <button className="strip-btn" aria-label="このコマに流線を追加" title="このコマに流線を追加" onClick={()=>addEffect('speed',selectedPanel.id)}><span className="strip-btn-label">流線</span></button>
            <span className="strip-spacer"/>
            {deselectStripButton}
          </>:<>
            <span className="strip-guide">コマ・画像・吹き出しを選ぶと、ここに操作が出ます</span>
            <span className="strip-spacer"/>
            <span className="strip-meta">{pageSize.width} × {pageSize.height} px ・ {panels.length}コマ</span>
          </>}
        </div>}
        <div className="canvas-scroll" ref={canvasScrollRef} onDragOver={onCanvasDragOver} onDragLeave={onCanvasDragLeave} onDrop={onDropImages} onPointerDown={e=>{if(e.target===e.currentTarget){setSelected(null);setSelectedPanelId(null);setSelectedEdgeId(null);}}}><div key={currentPage.id} className="page-wrap" style={{width:pageSize.width*inspectZoom,height:pageSize.height*inspectZoom}}><svg ref={svgRef} className={'page-svg'+(preview?' preview':'')+(preview&&inspect.gray?' inspect-gray':'')+(preview&&inspect.silent?' inspect-silent':'')} viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} style={{width:pageSize.width*inspectZoom,height:pageSize.height*inspectZoom,cursor:tool==='select'?'default':tool==='text'?'text':tool==='image'?'copy':tool==='bubble'?BUBBLE_CURSOR:'crosshair'}} onPointerDown={onDown} onContextMenu={e=>{e.preventDefault();if(preview)return;const p=point(e as unknown as PointerEvent<SVGSVGElement>);const hitBubble=[...bubbles].sort((a,b)=>(b.zIndex??0)-(a.zIndex??0)).find(b=>!b.hidden&&p.x>=b.x&&p.x<=b.x+b.width&&p.y>=b.y&&p.y<=b.y+b.height);const hitImage=hitBubble?undefined:[...images].sort((a,b)=>(b.zIndex??0)-(a.zIndex??0)).find(i=>!i.hidden&&pointInPlacement(i,i.rotation,p));const hitEffect=hitBubble||hitImage?undefined:[...effects].sort((a,b)=>(b.zIndex??0)-(a.zIndex??0)).find(ef=>!ef.hidden&&p.x>=ef.x&&p.x<=ef.x+ef.width&&p.y>=ef.y&&p.y<=ef.y+ef.height);const hitPanel=panels.find(panel=>pointInPanel(panel,p));const targetId=hitBubble?.id??hitImage?.id??hitEffect?.id??null;if(targetId){setSelected(targetId);setSelectedPanelId(null);}else if(hitPanel){setSelectedPanelId(hitPanel.id);setSelected(null);}setContextMenu({x:Math.min(e.clientX,window.innerWidth-230),y:Math.min(e.clientY,window.innerHeight-320),pageX:p.x,pageY:p.y,targetId,panelId:hitPanel?.id??null});}} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={()=>{setPanningId(null);setSnapGuides([]);setBoundaryDragUi(null);if(boundaryDragRef.current){setPanels(boundaryDragRef.current.beforePanels.panels);setTopology(boundaryDragRef.current.beforePanels.topology!);setBubbles(boundaryDragRef.current.beforePanels.bubbles);boundaryDragRef.current=null;}if(tailDragRef.current){setBubbles(tailDragRef.current.before.bubbles);tailDragRef.current=null;}if(tailBaseDragRef.current){setBubbles(tailBaseDragRef.current.before.bubbles);tailBaseDragRef.current=null;}if(dragRef.current){setImages(dragRef.current.before.images);setBubbles(dragRef.current.before.bubbles);setEffects(dragRef.current.before.effects??[]);dragRef.current=null;}if(effectResizeRef.current){setEffects(effectResizeRef.current.before.effects??[]);effectResizeRef.current=null;}if(scaleDragRef.current){setImages(scaleDragRef.current.before.images);scaleDragRef.current=null;}setSplitStart(null);setSplitEnd(null);}}>
          <defs>{panels.map(p=><clipPath id={`clip-${p.id}`} key={p.id}><path d={pointsToPath(displayPolygonOf(p))}/></clipPath>)}{bubbles.map(b=><clipPath id={`text-clip-${b.id}`} key={`text-clip-${b.id}`}><path d={bubbleOutlinePath(b)}/></clipPath>)}<clipPath id="page-clip"><rect width={pageSize.width} height={pageSize.height}/></clipPath><mask id="mat-mask"><rect width={pageSize.width} height={pageSize.height} fill="#ffffff"/>{panels.map(p=><path key={p.id} d={pointsToPath(displayPolygonOf(p))} fill="#000000"/>)}</mask><mask id="frame-knockout-mask" maskUnits="userSpaceOnUse" x={0} y={0} width={pageSize.width} height={pageSize.height}><rect width={pageSize.width} height={pageSize.height} fill="#ffffff"/>{bubbles.filter(b=>!b.hidden&&!b.clipToPanel&&isFramelessText(b)).map(b=>renderFramelessKnockout(b))}{frameKnockoutBubbles.map(b=><g key={b.id}><path d={bubbleOutlinePath(b)} fill="#000000" stroke="#000000" strokeWidth={(b.strokeWidth??3)+8} strokeLinejoin="round"/>{b.doubleFrame&&<path d={bubbleDoubleFramePath(b)} fill="#000000" stroke="#000000" strokeWidth={(b.strokeWidth??3)+8} strokeLinejoin="round"/>}{b.thoughtTail&&thoughtTailCircles(b).map((circle,index)=><circle key={index} cx={circle.x} cy={circle.y} r={circle.r} fill="#000000" stroke="#000000" strokeWidth={(b.strokeWidth??3)+8}/>)}</g>)}</mask><pattern id="tone-dots-light" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="#ffffff"/><circle cx="3" cy="3" r="1.1" fill="#b6bcc4"/><circle cx="9" cy="9" r="1.1" fill="#b6bcc4"/></pattern><pattern id="tone-dots-dark" width="7" height="7" patternUnits="userSpaceOnUse"><rect width="7" height="7" fill="#ffffff"/><circle cx="1.8" cy="1.8" r="1.7" fill="#6d747e"/><circle cx="5.3" cy="5.3" r="1.7" fill="#6d747e"/></pattern><pattern id="tone-dots" width="9" height="9" patternUnits="userSpaceOnUse"><rect width="9" height="9" fill="#ffffff"/><circle cx="2.2" cy="2.2" r="1.5" fill="#9aa0a8"/><circle cx="6.7" cy="6.7" r="1.5" fill="#9aa0a8"/></pattern>{images.filter(im=>im.grayscale||(im.contrast!==undefined&&im.contrast!==1)).map(im=><filter key={'f-'+im.id} id={`img-filter-${im.id}`} x="-5%" y="-5%" width="110%" height="110%">{im.grayscale&&<feColorMatrix type="saturate" values="0"/>}{(im.contrast!==undefined&&im.contrast!==1)&&<feComponentTransfer><feFuncR type="linear" slope={im.contrast} intercept={0.5-0.5*im.contrast}/><feFuncG type="linear" slope={im.contrast} intercept={0.5-0.5*im.contrast}/><feFuncB type="linear" slope={im.contrast} intercept={0.5-0.5*im.contrast}/></feComponentTransfer>}</filter>)}<pattern id="transparent-checker" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" fill="#fff"/><rect width="12" height="12" fill="#d5d5d5"/><rect x="12" y="12" width="12" height="12" fill="#d5d5d5"/></pattern></defs>{!preview&&background!=='transparent'&&<rect className="editor-only page-base" width={pageSize.width} height={pageSize.height} fill="#ffffff" pointerEvents="none"/>}{!preview&&background==='transparent'&&<rect className="editor-only" width={pageSize.width} height={pageSize.height} fill="url(#transparent-checker)" pointerEvents="none"/>}{!preview&&background!=='transparent'&&panels.filter(panel=>panelFill(panel)==='none').map(panel=><path key={'checker-'+panel.id} className="editor-only panel-checker" d={pointsToPath(displayPolygonOf(panel))} fill="url(#transparent-checker)" pointerEvents="none"/>)}{preview&&background==='transparent'&&<rect className="editor-only preview-white" width={pageSize.width} height={pageSize.height} fill="#ffffff" pointerEvents="none"/>}{showGuides&&!preview&&<g className="editor-only" pointerEvents="none"><rect x={printSettings.bleed} y={printSettings.bleed} width={pageSize.width-printSettings.bleed*2} height={pageSize.height-printSettings.bleed*2} fill="none" stroke="#d84e55" strokeWidth={1.5/zoom} strokeDasharray="8 5"/><rect x={printSettings.bleed+printSettings.safe} y={printSettings.bleed+printSettings.safe} width={pageSize.width-(printSettings.bleed+printSettings.safe)*2} height={pageSize.height-(printSettings.bleed+printSettings.safe)*2} fill="none" stroke="#3fa7ff" strokeWidth={1.5/zoom} strokeDasharray="8 5"/><text x={printSettings.bleed+4} y={printSettings.bleed+18} fontSize={13} fill="#d84e55">裁ち落とし</text><text x={printSettings.bleed+printSettings.safe+4} y={printSettings.bleed+printSettings.safe+18} fontSize={13} fill="#3fa7ff">安全領域</text></g>}{background!=='transparent'&&<rect className="page-mat" width={pageSize.width} height={pageSize.height} fill={background} mask="url(#mat-mask)" pointerEvents="none"/>}{!preview&&<rect className="editor-only page-outline" x={0} y={0} width={pageSize.width} height={pageSize.height} fill="none" stroke="#111318" strokeWidth={2.5/zoom} pointerEvents="none"/>}
          {panels.map(panel=>{const fill=panelFill(panel);return fill!=='none'?<path key={'fill-'+panel.id} className="panel-fill" d={pointsToPath(displayPolygonOf(panel))} fill={toneFill(fill)} pointerEvents="none"/>:null;})}
          {!preview&&panels.map((panel,index)=>{const b=displayBoundsOf(panel);const fs=Math.max(11,Math.min(20,Math.min(b.width,b.height)*0.09));return <text key={'num-'+panel.id} className="editor-only panel-number" x={b.left+fs*0.55} y={b.top+fs*0.55} dominantBaseline="hanging" fontSize={fs} pointerEvents="none">{index+1}</text>;})}
          {preview&&(inspect.order||inspect.area)&&<g className="editor-only inspect-only" pointerEvents="none">{panelReadingOrder.map((panel,index)=>{const b=displayBoundsOf(panel);const ratio=pageSize.width*pageSize.height>0?panelAllocationArea(panel)/(pageSize.width*pageSize.height)*100:0;return <g key={'inspect-'+panel.id}>{inspect.order&&<><circle className="inspect-order-badge" cx={Math.max(b.left+20,b.right-20)} cy={b.top+20} r={17}/><text className="inspect-order-num" x={Math.max(b.left+20,b.right-20)} y={b.top+20} textAnchor="middle" dominantBaseline="central">{index+1}</text></>}{inspect.area&&<><rect className="inspect-area-pill" x={b.left+8} y={Math.max(b.top+8,b.bottom-34)} width={86} height={26} rx={13}/><text className="inspect-area-text" x={b.left+51} y={Math.max(b.top+8,b.bottom-34)+13} textAnchor="middle" dominantBaseline="central">{ratio.toFixed(1)}%</text></>}</g>;})}</g>}
          {layers.map(entry=>{
            if(entry.kind==='borders')return <g key="borders" className="borders-layer" mask="url(#frame-knockout-mask)">{panelBorder.visible&&(gutter>0
            ? panels.map(panel=>panelFrameVisible(panel)?<g key={panel.id}>{frameHalo&&isLightColor(panelFrameColor(panel))&&<path className="editor-only panel-frame-halo" d={pointsToPath(displayPolygonOf(panel))} fill="none" stroke={BORDER_HALO} strokeWidth={panelFrameWidth(panel)+3} strokeLinejoin="miter" pointerEvents="none"/>}<path className="panel-frame" d={panelFramePath(panel,displayPolygonOf(panel))} fill="none" stroke={panelFrameColor(panel)} strokeWidth={panelFrameWidth(panel)} strokeLinejoin={panelFrameStyle(panel)==='rounded'?'round':'miter'} strokeDasharray={panelFrameDash(panel)} pointerEvents="none"/>{panelFrameStyle(panel)==='double'&&<path className="panel-frame panel-frame-inner" d={pointsToPath(insetPoints(displayPolygonOf(panel),panelFrameWidth(panel)*2.2))} fill="none" stroke={panelFrameColor(panel)} strokeWidth={Math.max(1,panelFrameWidth(panel)*0.6)} pointerEvents="none"/>}</g>:null).concat(dividerWidths(panelBorder).outer>0?[<rect key="outer-frame" className="outer-frame" {...outerFrameRect(pageSize,gutter,panelArea)} fill="none" stroke={panelBorder.color} strokeWidth={dividerWidths(panelBorder).outer} pointerEvents="none"/>]:[])
            : <>{topology.edges.filter(edge=>edge.kind!=='page-border').map(edge=>{const a=topology.vertices.find(v=>v.id===edge.startVertexId),b=topology.vertices.find(v=>v.id===edge.endVertexId);if(!a||!b)return null;return <g key={edge.id}>{frameHalo&&isLightColor(panelBorder.color)&&<line className="editor-only panel-frame-halo" x1={a.x} y1={a.y} x2={b.x} y2={b.y} fill="none" stroke={BORDER_HALO} strokeWidth={panelBorder.width+3} strokeLinejoin="miter" pointerEvents="none"/>}<line className="panel-edge" x1={a.x} y1={a.y} x2={b.x} y2={b.y} fill="none" stroke={panelBorder.color} strokeWidth={dividerWidths(panelBorder).inner} strokeLinecap="square" pointerEvents="none"/></g>;})}
          {frameHalo&&isLightColor(panelBorder.color)&&<rect className="editor-only panel-frame-halo" x={panelBorder.outerWidth/2} y={panelBorder.outerWidth/2} width={pageSize.width-panelBorder.outerWidth} height={pageSize.height-panelBorder.outerWidth} fill="none" stroke={BORDER_HALO} strokeWidth={panelBorder.outerWidth+3} pointerEvents="none"/>}{dividerWidths(panelBorder).outer>0&&<rect className="outer-frame" x={panelBorder.outerWidth/2} y={panelBorder.outerWidth/2} width={pageSize.width-panelBorder.outerWidth} height={pageSize.height-panelBorder.outerWidth} fill="none" stroke={panelBorder.color} strokeWidth={dividerWidths(panelBorder).outer} pointerEvents="none"/>}
          {panels.filter(panel=>panel.borderColor!==undefined||panel.borderWidth!==undefined||panel.borderVisible!==undefined||panel.borderStyle!==undefined).map(panel=>panelFrameVisible(panel)?<g key={panel.id}>{frameHalo&&isLightColor(panelFrameColor(panel))&&<path className="editor-only panel-frame-halo" d={pointsToPath(panel.points)} fill="none" stroke={BORDER_HALO} strokeWidth={panelFrameWidth(panel)+3} strokeLinejoin="miter" pointerEvents="none"/>}<path className="panel-frame" d={panelFramePath(panel,panel.points)} fill="none" stroke={panelFrameColor(panel)} strokeWidth={panelFrameWidth(panel)} strokeLinejoin={panelFrameStyle(panel)==='rounded'?'round':'miter'} strokeDasharray={panelFrameDash(panel)} pointerEvents="none"/>{panelFrameStyle(panel)==='double'&&<path className="panel-frame panel-frame-inner" d={pointsToPath(insetPoints(panel.points,panelFrameWidth(panel)*2.2))} fill="none" stroke={panelFrameColor(panel)} strokeWidth={Math.max(1,panelFrameWidth(panel)*0.6)} pointerEvents="none"/>}</g>:null)}</>)}
          {activeEdge&&(()=>{const a=topology.vertices.find(v=>v.id===activeEdge.startVertexId),b=topology.vertices.find(v=>v.id===activeEdge.endVertexId);return a&&b?<line className="editor-only edge-selected" x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#ff5a5f" strokeOpacity={0.8} strokeWidth={panelBorder.width+8} strokeLinecap="round" pointerEvents="none"/>:null;})()}
          {selectedPanel&&!selected&&<path className="editor-only" d={pointsToPath(displayPolygonOf(selectedPanel))} fill="rgba(63,167,255,0.05)" stroke="#3fa7ff" strokeWidth={3/zoom} pointerEvents="none"/>}
          </g>;
            if(entry.kind==='image'){const im=images.find(i=>i.id===entry.id);if(!im||im.hidden)return null;const src=assets.find(asset=>asset.id===im.assetId)?.src??im.src??'';return <g key={im.id} data-layer="image" clipPath={im.panelId?`url(#clip-${im.panelId})`:undefined} opacity={im.opacity} onPointerDown={e=>beginDrag(e,im.id,im.x,im.y)} className={selected===im.id?'selected-object':''}><image filter={(im.grayscale||(im.contrast!==undefined&&im.contrast!==1))?`url(#img-filter-${im.id})`:undefined} href={src} x={im.x} y={im.y} width={im.width} height={im.height} preserveAspectRatio="xMidYMid meet" transform={imageTransform(im)}/></g>;}
            if(entry.kind==='effect'){const ef=effects.find(item=>item.id===entry.id);if(!ef||ef.hidden)return null;const clipPanel=ef.panelId?panels.find(panel=>panel.id===ef.panelId):undefined;return <g key={ef.id} data-layer="effect" clipPath={clipPanel?`url(#clip-${clipPanel.id})`:undefined} opacity={ef.opacity??1} onPointerDown={e=>beginDrag(e,ef.id,ef.x,ef.y)}>{effectLines(ef).map((line,index)=>line.cx!==undefined?<path key={index} d={`M ${line.x1} ${line.y1} Q ${line.cx} ${line.cy} ${line.x2} ${line.y2}`} fill="none" stroke={ef.color??'#111111'} strokeWidth={line.width} strokeLinecap="round"/>:<line key={index} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} stroke={ef.color??'#111111'} strokeWidth={line.width} strokeLinecap="round"/>)}<rect x={ef.x} y={ef.y} width={ef.width} height={ef.height} fill="transparent"/></g>;}
            const b=bubbles.find(item=>item.id===entry.id);if(!b||b.hidden)return null;return <g key={b.id} data-layer="bubble" onPointerDown={e=>beginDrag(e,b.id,b.x,b.y)} onDoubleClick={e=>{if(preview)return;e.stopPropagation();setSelected(b.id);flushInlineEdit();inlineSnapshotRef.current=snapshot();inlineSelectAllRef.current=false;setEditingBubble(b.id);}}>{b.doubleFrame&&<path d={bubbleDoubleFramePath(b)} fill="none" stroke={b.strokeColor??'#17191d'} strokeWidth={Math.max(1.5,(b.strokeWidth??3)*0.7)} strokeLinejoin="round" pointerEvents="none"/>}<path clipPath={b.clipToPanel&&b.panelId?`url(#clip-${b.panelId})`:undefined} d={bubbleOutlinePath(b)} fill={b.fill??'#fff'} fillOpacity={b.fillOpacity??1} stroke={b.strokeColor??'#17191d'} strokeWidth={b.strokeWidth??3} strokeLinejoin="round" strokeLinecap={b.strokeStyle==='dotted'?'round':undefined} strokeDasharray={b.strokeStyle==='dotted'?`0.1 ${(b.strokeWidth??3)*1.5}`:undefined}/>{b.thoughtTail&&thoughtTailCircles(b).map((circle,index)=><circle key={index} cx={circle.x} cy={circle.y} r={circle.r} fill={b.fill??'#fff'} fillOpacity={b.fillOpacity??1} stroke={b.strokeColor??'#17191d'} strokeWidth={b.strokeWidth??3}/>)}<g data-layer="bubble-text" clipPath={b.clipToPanel||isFramelessText(b)?undefined:`url(#text-clip-${b.id})`} transform={`translate(${bubbleTextShift(b).x+(b.textOffsetX??0)} ${bubbleTextShift(b).y+(b.textOffsetY??0)})`}>{renderBubbleGlyphs(b)}</g>{selected===b.id&&!preview&&<><rect className="editor-only selection-halo" x={b.x} y={b.y} width={b.width} height={b.height} fill="none"/><rect className="editor-only selection-box" x={b.x} y={b.y} width={b.width} height={b.height} fill="none"/>{!b.locked&&(['n','e','s','w','nw','ne','se','sw'] as const).map(handle=>{const hx=handle.includes('w')?b.x:handle.includes('e')?b.x+b.width:b.x+b.width/2;const hy=handle.includes('n')?b.y:handle.includes('s')?b.y+b.height:b.y+b.height/2;const corner=handle.length===2;const hw=(corner?11:handle==='n'||handle==='s'?24:9)/zoom;const hh=(corner?11:handle==='n'||handle==='s'?9:24)/zoom;const hit=28/zoom;return <g key={handle}><rect className={`editor-only handle-hit bubble-handle-${handle}`} x={hx-hit/2} y={hy-hit/2} width={hit} height={hit} onPointerDown={e=>beginBubbleResize(e,b,handle)}/><rect className={`editor-only bubble-handle bubble-handle-${handle}`} data-handle={handle} x={hx-hw/2} y={hy-hh/2} width={hw} height={hh} rx={Math.min(hw,hh)/2.6} onPointerDown={e=>beginBubbleResize(e,b,handle)}/></g>;})}{!b.locked&&!b.tailHidden&&!b.thoughtTail&&[{x:b.tailX,y:b.tailY},...(b.extraTails??[])].map((_tail,tailIndex)=>{const base=tailBasePoint(b,tailIndex-1);return <g key={'base'+tailIndex}><circle className="editor-only" cx={base.x} cy={base.y} r={16/zoom} fill="transparent" onPointerDown={e=>beginTailBaseDrag(e,b,tailIndex-1)}/><circle className="editor-only tail-base-handle" data-tail-base={tailIndex-1} cx={base.x} cy={base.y} r={6/zoom} pointerEvents="none"/></g>;})}{tailDragUi?.id===b.id&&(()=>{const boundary=tailOrbitBoundary(b,tailDragUi.orbit);return <ellipse className={`editor-only tail-orbit-boundary${tailDragUi.extended?' tail-orbit-boundary-extended':''}`} cx={boundary.cx} cy={boundary.cy} rx={boundary.rx} ry={boundary.ry} pointerEvents="none"/>;})()}{tailDragUi?.id===b.id&&tailSnapPulse&&<circle key={tailSnapPulse.key} className="editor-only tail-snap-pulse" cx={tailSnapPulse.x} cy={tailSnapPulse.y} r={14/zoom} pointerEvents="none"/>}{!b.locked&&!b.tailHidden&&[{x:b.tailX,y:b.tailY},...(b.extraTails??[])].map((tail,tailIndex)=>{const tip=tailTip(b,tail,tailIndex===0);const extended=tailDragUi?.id===b.id&&tailDragUi.tailIndex===tailIndex-1&&tailDragUi.extended;return <g key={tailIndex}><circle className="editor-only" cx={tip.x} cy={tip.y} r={17/zoom} fill="transparent" onPointerDown={e=>beginTailDrag(e,b,tailIndex-1)}/><circle className={`editor-only tail-handle${extended?' tail-handle-extended':''}`} data-tail-handle={tailIndex-1} cx={tip.x} cy={tip.y} r={7/zoom} pointerEvents="none"/></g>;})}</>}</g>;
          })}
          {currentPage.page.pageNumber&&<text className="page-number" x={pageSize.width/2} y={pageSize.height-16} textAnchor="middle" fontSize={20} fontFamily="'Noto Sans JP',sans-serif" fill="#333333" pointerEvents="none">{currentPageIndex+1}</text>}
          {!preview&&image&&!image.hidden&&<g className="editor-only">{panningId===image.id&&image.panelId&&<image href={assets.find(asset=>asset.id===image.assetId)?.src??image.src??''} x={image.x} y={image.y} width={image.width} height={image.height} preserveAspectRatio="xMidYMid meet" opacity={0.35} pointerEvents="none" transform={imageTransform(image)}/>}<rect className="selection-halo" x={image.x} y={image.y} width={image.width} height={image.height} fill="none" transform={`rotate(${image.rotation} ${image.x+image.width/2} ${image.y+image.height/2})`}/><rect className="selection-box" x={image.x} y={image.y} width={image.width} height={image.height} fill="none" transform={`rotate(${image.rotation} ${image.x+image.width/2} ${image.y+image.height/2})`}/>{!image.locked&&handlePositions(image,image.rotation).map(handle=>{const hs=11/zoom;const hit=28/zoom;return <g key={handle.id}><rect className={`handle-hit image-handle-${handle.id}`} x={handle.x-hit/2} y={handle.y-hit/2} width={hit} height={hit} onPointerDown={e=>beginScale(e,image,handle.id)}/><rect className={`image-handle image-handle-${handle.id}`} x={handle.x-hs/2} y={handle.y-hs/2} width={hs} height={hs} rx={hs/2.6} transform={`rotate(${image.rotation} ${handle.x} ${handle.y})`} onPointerDown={e=>beginScale(e,image,handle.id)}/></g>;})}</g>}
{!preview&&effect&&!effect.hidden&&<g className="editor-only"><rect className="selection-halo" x={effect.x} y={effect.y} width={effect.width} height={effect.height} fill="none"/><rect className="selection-box" x={effect.x} y={effect.y} width={effect.width} height={effect.height} fill="none"/>{!effect.locked&&(['nw','ne','se','sw'] as const).map(handle=>{const hx=handle.includes('w')?effect.x:effect.x+effect.width;const hy=handle.includes('n')?effect.y:effect.y+effect.height;const hs=11/zoom;const hit=28/zoom;return <g key={handle}><rect className={`handle-hit effect-handle-${handle}`} x={hx-hit/2} y={hy-hit/2} width={hit} height={hit} onPointerDown={e=>beginEffectResize(e,effect,handle)}/><rect className={`image-handle effect-handle-${handle}`} x={hx-hs/2} y={hy-hs/2} width={hs} height={hs} rx={hs/2.6} onPointerDown={e=>beginEffectResize(e,effect,handle)}/></g>;})}</g>}
          {editingBubbleId&&!preview&&(()=>{const b=bubbles.find(item=>item.id===editingBubbleId);if(!b)return null;return <foreignObject x={b.x} y={b.y} width={b.width} height={b.height}><textarea ref={inlineEditorRef} className="bubble-inline-edit" aria-label="吹き出しの文字を編集" autoFocus value={b.text} onFocus={e=>{if(inlineSelectAllRef.current){inlineSelectAllRef.current=false;e.currentTarget.select();}}} style={{writingMode:b.vertical?'vertical-rl':'horizontal-tb',fontSize:Math.max(12,b.fontSize*0.92),lineHeight:b.lineSpacing??DEFAULT_LINE_SPACING,fontFamily:glyphFontFamily(b.fontFamily,b.text),fontWeight:b.bold?700:500,fontStyle:b.italic?'italic':'normal',textAlign:b.textAlign==='start'?'left':b.textAlign==='end'?'right':'center'}} onPointerDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onBlur={()=>{if(editingBubbleIdRef.current!==b.id)return;setEditingBubble(null);flushInlineEdit();}} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape')e.currentTarget.blur();}} onChange={e=>{const patch=fitBubbleForText(b,e.target.value);setBubbles(prev=>prev.map(item=>item.id===b.id?{...item,...patch}:item));}}/></foreignObject>;})()}
          {splitStart&&splitEnd&&<line className="editor-only" x1={splitStart.x} y1={splitStart.y} x2={splitEnd.x} y2={splitEnd.y} stroke={snapSplitLine(splitStart,splitEnd).snapped?'#3fa7ff':'#d84e55'} strokeWidth="3" strokeDasharray="9 6"/>}
          {snapGuides.length>0&&!preview&&<g className="editor-only snap-guides" pointerEvents="none">{snapGuides.map((guide,index)=>guide.axis==='x'?<line key={index} x1={guide.position} y1={guide.from} x2={guide.position} y2={guide.to} strokeWidth={1.5/zoom}/>:<line key={index} x1={guide.from} y1={guide.position} x2={guide.to} y2={guide.position} strokeWidth={1.5/zoom}/>)}</g>}{assetDrag&&assetDrag.point&&!preview&&(()=>{const asset=assets.find(a=>a.id===assetDrag.assetId);if(!asset)return null;const fs=14/zoom;if(!assetDrag.insidePage){const lx=Math.max(8,Math.min(pageSize.width-8,assetDrag.point.x));const ly=Math.max(fs+8,Math.min(pageSize.height-8,assetDrag.point.y));return <g className="editor-only asset-drop-ghost" pointerEvents="none"><text className="asset-drop-label" x={lx} y={ly} fontSize={fs} fill="#ff8a8f">ページ外：配置できません</text></g>;}const panel=resolveTargetPanel(assetDrag.panelId);const placement=placementForAsset(asset,{bounds:panel?displayBoundsOf(panel):undefined,panelImageCount:panel?images.filter(i=>i.panelId===panel.id).length:0,pageSize,dropPoint:assetDrag.point});const label=panel?`${panelLabel(panel)}：${placement.kind==='background'?'背景として配置':placement.kind==='front'?'前素材として配置':'コマに配置'}`:'コマ外に配置';const bounds=panel?displayBoundsOf(panel):null;const lx=bounds?bounds.left+8/zoom:Math.max(8,Math.min(pageSize.width-8,assetDrag.point.x+12/zoom));const ly=bounds?bounds.top+fs+8/zoom:Math.max(fs+8,Math.min(pageSize.height-8,assetDrag.point.y-12/zoom));return <g className="editor-only asset-drop-ghost" pointerEvents="none">{panel&&<path d={pointsToPath(displayPolygonOf(panel))} fill="rgba(63,167,255,0.14)" stroke="#3fa7ff" strokeWidth={3/zoom}/>} <image href={asset.src} x={placement.x} y={placement.y} width={placement.width} height={placement.height} preserveAspectRatio="xMidYMid meet" opacity={0.55} clipPath={panel?`url(#clip-${panel.id})`:undefined}/>{!panel&&<rect x={placement.x} y={placement.y} width={placement.width} height={placement.height} fill="none" stroke="#3fa7ff" strokeWidth={2/zoom} strokeDasharray={`${7/zoom} ${5/zoom}`}/>}<text className="asset-drop-label" x={lx} y={ly} fontSize={fs} fill="#ffffff">{label}</text></g>;})()}
        </svg>{floatingMiniBar}{edgeChip}{boundaryDragUi&&<div className="boundary-dim" role="status" aria-label="境界の寸法" style={{left:Math.max(4,Math.min(pageSize.width*zoom-160,boundaryDragUi.x*zoom+10)),top:Math.max(4,boundaryDragUi.y*zoom-28)}}>{boundaryDragUi.label}</div>}</div></div><div className="zoom-float"><button aria-label="縮小" title="縮小" onClick={()=>setZoom(z=>Math.max(.12,Math.round(z/1.18*1000)/1000))}><ZoomOut size={16}/></button><span aria-label="ズーム倍率">{Math.round(zoom*100)}%</span><button aria-label="拡大" title="拡大" onClick={()=>setZoom(z=>Math.min(3,Math.round(z*1.18*1000)/1000))}><ZoomIn size={16}/></button><button aria-label="全体表示" title="全体表示" onClick={()=>fitZoom(pageSize)}>全体</button></div>{!preview&&<footer className="statusbar" role="status" aria-live="polite"><span className="status-dot"/>{notice}<span className="status-right" aria-label="ズーム倍率">{Math.round(zoom*100)}%　|　Ctrl+ホイール：拡大縮小　|　Ctrl+C/V：コピペ　|　矢印キー：微調整　|　Ctrl+Z：元に戻す</span></footer>}
{showGuide&&<div className="stage-guide" role="status" aria-label="作成の手順"><ol>{guideSteps.map((step,index)=><li key={step.label} className={step.done?'done':index===guideStep?'current':''}><span className="stage-guide-num">{index+1}</span>{step.label}</li>)}</ol>{guideStep===0&&<button onClick={()=>setLeftTab('presets')}>コマ割りを開く</button>}{guideStep===1&&<button onClick={()=>{pendingPanelIdRef.current=null;imageRef.current?.click();}}>画像を追加</button>}{guideStep===2&&<button onClick={()=>{const panel=selectedPanel??panelReadingOrder[0];if(panel)createBubbleInPanel(panel,false);}}>吹き出しを追加</button>}<button className="stage-guide-close" aria-label="ガイドを閉じる" onClick={()=>setGuideDismissed(true)}>×</button></div>}
      {!preview&&(tool==='bubble'||tool==='text')&&<div className="placement-hint" role="status">配置する場所をクリックしてください{tool==='bubble'?`（「${pendingBubble.name}」）`:'（枠なし縦書き）'}<span>Escでキャンセル</span></div>}
      {!preview&&!showGuide&&!bubble&&!image&&!effect&&!selectedPanel&&!selectedEdgeId&&<div className="selection-hint"><span>吹き出しやコマを選ぶと設定が出ます</span><button onClick={()=>setLeftTab('text')}>吹き出しを追加</button></div>}
      </main>
      {!preview&&(bubble||image||effect||selectedPanel)&&<aside key={bubble?'bubble':image?'image':effect?'effect':'panel'} className="inspector property-pane"><div className="inspector-head"><strong>{bubble?'吹き出し':image?'画像':effect?EFFECT_LABELS[effect.kind]:panelLabel(selectedPanel!)}</strong><button className="mini-button" aria-label="プロパティを閉じる" onClick={()=>{setSelected(null);setSelectedPanelId(null);}}><X size={14}/></button></div>
        {bubble?<><section className="property-section"><label>文字</label><textarea value={bubble.text} onChange={e=>updateBubble(fitBubbleForText(bubble,e.target.value))}/><p className="hint">ルビは ｜漢字《かんじ》 の形で書けます（漢字《かんじ》でも可）。</p>{bubbleAdvice&&<div className="dialogue-meter" aria-label="セリフ量の目安"><div className="dialogue-stats"><span>セリフ {bubbleAdvice.characters}字</span><span>{bubble.vertical?'約':'約'}{bubbleAdvice.estimatedLines}{bubble.vertical?'列':'行'}</span>{bubbleAdvice.occupancy!==null&&<span>コマの約{Math.round(bubbleAdvice.occupancy*100)}%</span>}</div><p>{bubbleAdvice.advice}</p></div>}</section><section className="property-section"><label>形状</label><div className="shape-grid">{([['oval','丸'],['rounded','角丸'],['rect','四角'],['hex','六角'],['tag','タグ'],['cloud','雲形'],['shout','叫び']] as const).map(([kind,label],index)=><button key={kind} aria-label={label} aria-pressed={bubble.kind===kind} className={bubble.kind===kind?'bubble-choice selected':'bubble-choice'} onClick={()=>updateBubble(fitBubbleForText(bubble,bubble.text,{kind}))}><svg className="bubble-preview" viewBox="-2 -4 104 76"><path d={bubbleOutlinePath({id:'preview',x:10,y:7,width:80,height:48,tailX:34,tailY:66,text:'',fontSize:20,vertical:false,kind,wobble:0.8,wobbleSeed:index*1.37+0.6})} fill="#fff" stroke="#17191d" strokeWidth="2.4" strokeLinejoin="round"/><text x="50" y="36" textAnchor="middle" fontSize="14" fontWeight="700" fontFamily="'Kiwi Maru',sans-serif" fill="#17191d">文字</text></svg><span>{label}</span></button>)}</div>{bubble.kind==='cloud'&&<><div className="field-row"><label>もくもくの数</label><span className="style-control"><input type="range" aria-label="もくもくの数" min="4" max="20" step="1" value={bubble.cloudBumps??9} onChange={e=>updateBubble({cloudBumps:Number(e.target.value)})}/><span className="range-value">{bubble.cloudBumps??9}</span></span></div><p className="hint">心の声は丸しっぽと合わせて。もくもくを減らすと大きく柔らかく、増やすと細かくなります。</p></>}{bubble.kind==='shout'&&shout&&<><div className="field-row"><label>とげ数</label><NumberField ariaLabel="とげ数" min={6} max={32} step={1} value={bubble.shoutSpikes??16} onCommit={v=>updateBubble({shoutSpikes:v})}/></div><div className="field-row"><label>外側（凸）</label><span className="style-control"><input type="range" aria-label="外側（凸）" min="0.6" max="1.5" step="0.01" value={shout.outer} onChange={e=>{const outer=Number(e.target.value);updateBubble({shoutOuter:outer,shoutInner:Math.min(shout.inner,outer-0.05),shoutDepth:undefined});}}/><span className="range-value">{Math.round(shout.outer*100)}%</span></span></div><div className="field-row"><label>内側（凹）</label><span className="style-control"><input type="range" aria-label="内側（凹）" min="0.25" max={Math.max(0.26,shout.outer-0.05)} step="0.01" value={shout.inner} onChange={e=>updateBubble({shoutOuter:shout.outer,shoutInner:Number(e.target.value),shoutDepth:undefined})}/><span className="range-value">{Math.round(shout.inner*100)}%</span></span></div><p className="hint">外側はとげの先端、内側は谷の位置です（吹き出しの大きさに対する割合）。</p></>}<div className="field-row"><label>アール（丸み）</label><span className="style-control"><input type="range" aria-label="アール（丸み）" min="0" max="1" step="0.05" value={bubble.bluntness??DEFAULT_BLUNTNESS} onChange={e=>updateBubble({bluntness:Number(e.target.value)})}/><span className="range-value">{Math.round((bubble.bluntness??DEFAULT_BLUNTNESS)*100)}%</span></span></div><p className="hint">下げるほど卵型の尖りが残り、上げるほど側面が張って丸みが強くなります。</p><div className="field-row"><label>輪郭の揺れ</label><input type="range" aria-label="輪郭の揺れ" min="0" max="1" step="0.05" value={bubble.wobble??0} onChange={e=>updateBubble({wobble:Number(e.target.value)})}/></div><div className="toggle-grid"><label className="check-row"><input type="checkbox" checked={bubble.doubleFrame===true} onChange={e=>updateBubble({doubleFrame:e.target.checked})}/> 二重線</label><label className="check-row"><input type="checkbox" checked={bubble.strokeStyle==='dotted'} onChange={e=>updateBubble({strokeStyle:e.target.checked?'dotted':undefined})}/> 点線（ささやき）</label><label className="check-row"><input type="checkbox" checked={bubble.strokeStyle==='wavy'} onChange={e=>updateBubble({strokeStyle:e.target.checked?'wavy':undefined})}/> 波線（震え声）</label></div></section><section className="property-section"><label>トゲ</label><div className="toggle-grid"><label className="check-row"><input type="checkbox" checked={bubble.tailHidden===true} onChange={e=>updateBubble({tailHidden:e.target.checked})}/> トゲを隠す</label><label className="check-row"><input type="checkbox" checked={bubble.thoughtTail===true} onChange={e=>updateBubble({thoughtTail:e.target.checked})}/> 丸しっぽ</label><label className="check-row"><input type="checkbox" checked={bubble.tailFixed===true} onChange={e=>updateBubble({tailFixed:e.target.checked})}/> トゲ先端を固定</label></div><div className="field-grid"><div className="field-row"><label>トゲ幅</label><NumberField min={8} max={80} value={Math.round(bubble.tailWidth??bubbleTail!.tailWidth)} onCommit={value=>updateBubble({tailWidth:value})}/></div><div className="field-row"><label>トゲ長さ</label><NumberField min={4} max={Math.round(maxTailLength(bubble))} value={Math.round(effectiveTailLength(bubble))} onCommit={value=>{const point=tailPointForLength(bubble,value);updateBubble({tailX:point.x,tailY:point.y,tailLength:undefined});}}/></div></div><div className="field-row"><label>トゲの鈍角さ</label><span className="style-control"><input type="range" aria-label="トゲの鈍角さ" min="0" max="1" step="0.05" value={bubble.tailBluntness??DEFAULT_TAIL_BLUNTNESS} onChange={e=>updateBubble({tailBluntness:Number(e.target.value)})}/><span className="range-value">{Math.round((bubble.tailBluntness??DEFAULT_TAIL_BLUNTNESS)*100)}%</span></span></div><p className="hint">上げるほどつけ根が太くなり、先端の角度が鈍くなります。</p>{!bubble.tailHidden&&!bubble.thoughtTail&&<><div className="field-row"><label>つけ根の位置</label><span className="style-control"><input type="range" aria-label="つけ根の位置" min="-40" max="40" step="1" value={Math.round((bubble.tailBaseAngle??0)*180/Math.PI)} onChange={e=>updateBubble({tailBaseAngle:Number(e.target.value)*Math.PI/180})}/><span className="range-value">{Math.round((bubble.tailBaseAngle??0)*180/Math.PI)}°</span><button className="mini-button" aria-label="つけ根を中央に戻す" title="つけ根を中央に戻す" onClick={()=>updateBubble({tailBaseAngle:undefined})}>中央</button></span></div></>}{(bubble.extraTails??[]).map((_tail,index)=><div className="field-row" key={index}><label>{'トゲ'+(index+2)}</label><button className="action-button" onClick={()=>updateBubble({extraTails:(bubble.extraTails??[]).filter((_,i)=>i!==index)})}>削除</button></div>)}<button className="action-button" disabled={(bubble.extraTails??[]).length>=3} onClick={addBubbleTail}>トゲを追加</button><p className="hint">青い先端＝向きと長さ、白い輪＝つけ根の位置。トゲは吹き出しの大きさに合わせて伸びすぎない長さで止まります。つけ根を横にずらすと、向きはそのままで付け根だけ寄せられます。</p></section><section className="property-section"><label>サイズ</label><div className="format-row"><button type="button" aria-label="太字" title="太字" aria-pressed={bubble.bold===true} className={bubble.bold?'format-btn active':'format-btn'} onClick={()=>updateBubble({bold:!bubble.bold})}><Bold size={15}/></button><button type="button" aria-label="斜体" title="斜体" aria-pressed={bubble.italic===true} className={bubble.italic?'format-btn active':'format-btn'} onClick={()=>updateBubble({italic:!bubble.italic})}><Italic size={15}/></button><button type="button" aria-label="縦書き" title="縦書き" aria-pressed={bubble.vertical} className={bubble.vertical?'format-btn format-btn-text active':'format-btn format-btn-text'} onClick={()=>updateBubble(fitBubbleForText(bubble,bubble.text,{vertical:!bubble.vertical}))}>縦</button><span className="format-sep"/>{([['start',bubble.vertical?'上':'左',AlignLeft],['center','中央',AlignCenter],['end',bubble.vertical?'下':'右',AlignRight]] as const).map(([value,label,Icon])=><button key={value} type="button" aria-label={`文字揃え ${label}`} title={`文字揃え ${label}`} aria-pressed={(bubble.textAlign??'center')===value} className={(bubble.textAlign??'center')===value?'format-btn active':'format-btn'} onClick={()=>updateBubble({textAlign:value})}><span className={bubble.vertical?'align-icon-vertical':undefined}><Icon size={15}/></span></button>)}</div><div className="font-size-row"><label>文字サイズ</label><input type="range" aria-label="文字サイズスライダー" min="10" max="64" step="1" value={Math.min(64,Math.max(10,bubble.fontSize))} onChange={e=>updateBubble(fitBubbleForText(bubble,bubble.text,{fontSize:Number(e.target.value)}))}/><NumberField min={8} max={96} value={bubble.fontSize} onCommit={value=>updateBubble(fitBubbleForText(bubble,bubble.text,{fontSize:value}))}/></div><div className="font-size-chips">{[16,19,22,26,32,40].map(size=><button key={size} type="button" className={bubble.fontSize===size?'font-size-chip selected':'font-size-chip'} aria-label={`文字サイズ ${size}`} aria-pressed={bubble.fontSize===size} onClick={()=>updateBubble(fitBubbleForText(bubble,bubble.text,{fontSize:size}))}>{size}</button>)}</div><div className="field-grid"><div className="field-row"><label>X位置</label><NumberField value={Math.round(bubble.x)} onCommit={value=>updateBubble({x:value})}/></div><div className="field-row"><label>Y位置</label><NumberField value={Math.round(bubble.y)} onCommit={value=>updateBubble({y:value})}/></div><div className="field-row"><label>幅</label><NumberField ariaLabel="吹き出しの幅" min={36} max={2000} value={Math.round(bubble.width)} onCommit={value=>updateBubble({width:value,manualSize:true})}/></div><div className="field-row"><label>高さ</label><NumberField ariaLabel="吹き出しの高さ" min={28} max={2000} value={Math.round(bubble.height)} onCommit={value=>updateBubble({height:value,manualSize:true})}/></div></div><div className="button-grid"><button className="action-button" onClick={()=>{const cx=bubble.x+bubble.width/2,cy=bubble.y+bubble.height/2,width=Math.max(36,bubble.width*0.9),height=Math.max(28,bubble.height*0.9);updateBubble({width,height,x:cx-width/2,y:cy-height/2,manualSize:true});}}>10% 小さく</button><button className="action-button" onClick={()=>{const cx=bubble.x+bubble.width/2,cy=bubble.y+bubble.height/2,width=bubble.width*1.1,height=bubble.height*1.1;updateBubble({width,height,x:cx-width/2,y:cy-height/2,manualSize:true});}}>10% 大きく</button></div><p className="hint">ハンドルでも変えられます（Shiftで縦横比固定）。手で決めた大きさは文字を変えても保たれます。</p><button className="action-button" onClick={()=>{updateBubble({...fitBubbleForText({...bubble,manualSize:undefined},bubble.text),manualSize:undefined});setNotice('文字量に合わせて吹き出しの大きさを調整しました');}}>文字量に合わせる</button></section><details className="property-section font-details"><summary>フォント</summary><FontPicker value={bubble.fontFamily??ANTIQUE_FONT} onChange={value=>updateBubble({fontFamily:value})}/></details><section className="property-section"><label>色</label><div className="shape-options"><button onClick={()=>updateBubble({fill:'#ffffff',fillOpacity:0.9,strokeColor:'#17191d',strokeWidth:2,textColor:'#111111'})}>通常</button><button onClick={()=>updateBubble({fill:'#111111',fillOpacity:1,strokeColor:'#111111',strokeWidth:2,textColor:'#ffffff'})}>黒フキ</button><button onClick={()=>updateBubble({kind:'rect',fill:'#ffffff',fillOpacity:0.9,strokeColor:'#17191d',strokeWidth:2,textColor:'#111111',tailHidden:true})}>ナレーション</button><button onClick={()=>updateBubble({fill:'none',strokeWidth:0,tailHidden:true,textColor:'#111111',textStrokeColor:'#ffffff',textStrokeWidth:Math.max(6,Math.round(bubble.fontSize*0.34))})}>枠なし</button><button onClick={()=>updateBubble({fill:'none',strokeWidth:0,tailHidden:true,textColor:'#e7548c',textStrokeColor:'#ffffff',textStrokeWidth:Math.max(6,Math.round(bubble.fontSize*0.3)),bold:true})}>声ピンク</button><button onClick={()=>updateBubble({fill:'none',strokeWidth:0,tailHidden:true,textColor:'#e7548c',textStrokeColor:'#ffffff',textStrokeWidth:Math.max(8,Math.round(bubble.fontSize*0.42)),bold:true,glyphRotation:-8,glyphRotationJitter:12,textArc:0.25})}>SFXピンク</button><button onClick={()=>updateBubble({fill:'none',strokeWidth:0,tailHidden:true,textColor:'#2f6fd0',textStrokeColor:'#ffffff',textStrokeWidth:Math.max(6,Math.round(bubble.fontSize*0.3)),bold:true,glyphRotation:6})}>機械音</button></div><p className="hint">声・SFXは枠なし＋白フチ＋役割色がカラー同人の定番。効果は弱め既定から足す形です。</p><div className="field-row"><label>中の色</label><span className="style-control"><select aria-label="吹き出しの中の色" value={bubble.fill===undefined||bubble.fill==='#ffffff'?'#ffffff':bubble.fill==='#111111'||bubble.fill==='#000000'?'#111111':bubble.fill==='none'?'none':'custom'} onChange={e=>{if(e.target.value!=='custom')updateBubble({fill:e.target.value});}}><option value="#ffffff">白</option><option value="#111111">黒</option><option value="none">なし（透明）</option><option value="custom">カスタム</option></select><input type="color" aria-label="吹き出しの塗り色" value={bubble.fill&&bubble.fill!=='none'?bubble.fill:'#ffffff'} onChange={e=>updateBubble({fill:e.target.value})}/></span></div><div className="field-row"><label>中の透かし</label><span className="style-control"><input type="range" aria-label="吹き出しの中の不透明度" min="0.3" max="1" step="0.05" value={bubble.fillOpacity??1} onChange={e=>updateBubble({fillOpacity:Number(e.target.value)})}/><span className="range-value">{Math.round((bubble.fillOpacity??1)*100)}%</span></span></div><div className="field-row"><label>枠線の色</label><input type="color" aria-label="吹き出しの枠線の色" value={bubble.strokeColor??'#17191d'} onChange={e=>updateBubble({strokeColor:e.target.value})}/></div><div className="field-row"><label>枠線の太さ</label><select aria-label="吹き出しの枠線の太さ" value={bubble.strokeWidth??3} onChange={e=>updateBubble({strokeWidth:Number(e.target.value)})}>{[0,2,3,5,8,12].map(w=><option key={w} value={w}>{w+'px'}</option>)}</select></div><div className="field-row"><label>文字色</label><input type="color" aria-label="文字色" value={bubble.textColor??'#111111'} onChange={e=>updateBubble({textColor:e.target.value})}/></div></section><details className="property-section"><summary>詳細</summary><span className="property-sublabel">文字の変形</span><div className="field-row"><label>弧状変形</label><span className="style-control"><input type="range" aria-label="弧状変形" min="-1" max="1" step="0.05" value={bubble.textArc??0} onChange={e=>updateBubble({textArc:Number(e.target.value)||undefined})}/><span className="range-value">{Math.round((bubble.textArc??0)*100)}%</span></span></div><div className="field-row"><label>文字ごと角度</label><span className="style-control"><input type="range" aria-label="文字ごと角度" min="-45" max="45" step="1" value={bubble.glyphRotation??0} onChange={e=>updateBubble({glyphRotation:Number(e.target.value)||undefined})}/><span className="range-value">{bubble.glyphRotation??0}°</span></span></div><div className="field-row"><label>角度のばらつき</label><span className="style-control"><input type="range" aria-label="角度のばらつき" min="0" max="30" step="1" value={bubble.glyphRotationJitter??0} onChange={e=>updateBubble({glyphRotationJitter:Number(e.target.value)||undefined})}/><span className="range-value">±{bubble.glyphRotationJitter??0}°</span></span></div><span className="property-sublabel">行間・字間</span><div className="field-grid"><div className="field-row"><label>行間</label><NumberField min={0.8} max={2.4} step={0.05} value={bubble.lineSpacing??DEFAULT_LINE_SPACING} onCommit={value=>updateBubble(fitBubbleForText(bubble,bubble.text,{lineSpacing:value}))}/></div><div className="field-row"><label>字間</label><NumberField min={-2} max={12} step={1} value={bubble.letterSpacing??0} onCommit={value=>updateBubble(fitBubbleForText(bubble,bubble.text,{letterSpacing:value}))}/></div></div><span className="property-sublabel">トゲの形</span><div className="field-row"><label>トゲの曲がり</label><input type="range" min="-1" max="1" step="0.1" value={bubble.tailCurve??0} onChange={e=>updateBubble({tailCurve:Number(e.target.value)})}/></div><span className="property-sublabel">文字のフチ</span><div className="field-row"><label>文字のフチ</label><span className="style-control"><input type="range" aria-label="文字のフチの太さ" min="0" max="24" step="0.5" value={bubble.textStrokeWidth??0} onChange={e=>updateBubble({textStrokeWidth:Number(e.target.value)})}/><input type="color" aria-label="文字のフチ色" value={bubble.textStrokeColor??'#ffffff'} onChange={e=>updateBubble({textStrokeColor:e.target.value})}/></span></div><div className="field-row"><label>二重フチ（外側）</label><span className="style-control"><input type="range" aria-label="二重フチの太さ" min="0" max="16" step="0.5" value={bubble.textStroke2Width??0} onChange={e=>updateBubble({textStroke2Width:Number(e.target.value)})}/><input type="color" aria-label="二重フチの色" value={bubble.textStroke2Color??'#111111'} onChange={e=>updateBubble({textStroke2Color:e.target.value})}/></span></div><p className="hint">文字のフチは太さ0でなし。二重フチは外側にもう1色重ねます（白フチ＋黒フチなど）。</p><span className="property-sublabel">文字の位置</span><div className="field-grid"><div className="field-row"><label>文字X</label><NumberField min={-400} max={400} step={1} value={bubble.textOffsetX??0} onCommit={v=>updateBubble({textOffsetX:v})}/></div><div className="field-row"><label>文字Y</label><NumberField min={-400} max={400} step={1} value={bubble.textOffsetY??0} onCommit={v=>updateBubble({textOffsetY:v})}/></div></div><div className="toggle-grid"><label className="check-row"><input type="checkbox" checked={bubble.clipToPanel===true} disabled={!bubble.panelId} onChange={e=>updateBubble({clipToPanel:e.target.checked})}/> コマで切る</label></div></details></>:image?<section className="property-section"><label>位置・サイズ</label><div className="file-name">{image.name}</div><div className="field-grid">{(['x','y','width','height','rotation'] as const).map(k=><div className="field-row" key={k}><label>{{x:'X位置',y:'Y位置',width:'幅',height:'高さ',rotation:'回転'}[k]}</label><NumberField min={k==='width'||k==='height'?1:undefined} value={Math.round(image[k])} onCommit={value=>updateImage(k,value)}/></div>)}</div><div className="button-grid"><button className="action-button" onClick={()=>updateImage('width',Math.max(1,Math.round(image.width*0.9)))}>10% 小さく</button><button className="action-button" onClick={()=>updateImage('width',Math.round(image.width*1.1))}>10% 大きく</button></div><p className="hint">選択中の画像の四隅のハンドルをドラッグしても変えられます。</p><label className="check-row"><input type="checkbox" checked={image.keepAspectRatio!==false} onChange={e=>updateImageAspect(e.target.checked)}/> 縦横比を固定</label><div className="field-row"><label>不透明度</label><input type="range" min="0" max="1" step="0.05" value={image.opacity} onChange={e=>updateImage('opacity',Number(e.target.value))}/></div><label className="check-row"><input type="checkbox" checked={image.grayscale===true} onChange={e=>commitElements({images:images.map(i=>i.id===image.id?{...i,grayscale:e.target.checked||undefined}:i),bubbles})}/> モノクロ化</label><div className="field-row"><label>コントラスト</label><input type="range" aria-label="コントラスト" min="0.5" max="1.8" step="0.05" value={image.contrast??1} onChange={e=>commitElements({images:images.map(i=>i.id===image.id?{...i,contrast:Number(e.target.value)}:i),bubbles})}/></div>{image.panelId&&(image.coverMode||image.backgroundFixed)&&(()=>{const panel=panels.find(item=>item.id===image.panelId);if(!panel)return null;const bd=displayBoundsOf(panel);const focal={focalX:image.focalX??deriveFocal(image,bd).focalX,focalY:image.focalY??deriveFocal(image,bd).focalY};const setFocal=(patch:Partial<typeof focal>)=>commitElements({images:images.map(i=>i.id===image.id?applyFocal(i,bd,{...focal,...patch}):i),bubbles});return <><div className="field-row"><label>焦点X</label><span className="style-control"><input type="range" aria-label="焦点X" min="0" max="100" step="1" value={Math.round(focal.focalX*100)} onChange={e=>setFocal({focalX:Number(e.target.value)/100})}/><span className="range-value">{Math.round(focal.focalX*100)}%</span></span></div><div className="field-row"><label>焦点Y</label><span className="style-control"><input type="range" aria-label="焦点Y" min="0" max="100" step="1" value={Math.round(focal.focalY*100)} onChange={e=>setFocal({focalY:Number(e.target.value)/100})}/><span className="range-value">{Math.round(focal.focalY*100)}%</span></span></div><p className="hint">顔など残したい位置。コマの大きさや割り付けを変えても、この位置を基準に切り取りが保たれます。</p></>;})()}</section>:null}
        {selectedPanel&&!bubble&&!image&&!effect&&<><section className="property-section"><label>コマ</label><button className="delete-button" onClick={()=>{pendingPanelIdRef.current=selectedPanel.id;imageRef.current?.click();}}><ImagePlus size={15}/> このコマに画像を追加</button>{panelNeighbors(topology,selectedPanel.id).map(neighbor=>{const target=panels.find(p=>p.id===neighbor.panelId);return target?<button key={neighbor.edgeId} className="action-button" onClick={()=>mergeWithNeighbor(neighbor.edgeId)}>{panelLabel(target)}と結合</button>:null;})}</section><section className="property-section dialogue-allocation"><label>セリフ量とコマ配分</label>{selectedPanelLoad&&<><div className="dialogue-stats"><span>セリフ {selectedPanelLoad.characters}字</span><span>吹き出し {selectedPanelLoad.bubbleCount}</span><span>占有 約{Math.round(selectedPanelLoad.occupancy*100)}%</span>{selectedPanelLoad.faceZoneCoverage>0.02&&<span>顔まわり 約{Math.round(selectedPanelLoad.faceZoneCoverage*100)}%</span>}</div>{selectedAllocation?<><div className="allocation-row"><span>ページ配分</span><strong>{Math.round(selectedAllocation.currentShare*100)}% → {Math.round(selectedAllocation.suggestedShare*100)}%</strong><span>{selectedAllocation.action==='expand'?'広げる候補':selectedAllocation.action==='shrink'?'絞れる候補':'今の配分でよい'}</span></div><div className="allocation-bar" aria-hidden="true"><span style={{width:`${Math.min(100,selectedAllocation.currentShare*100)}%`}}/><i style={{left:`${Math.min(100,selectedAllocation.suggestedShare*100)}%`}}/></div><p className="hint">{selectedAllocation.advice} 配分案はセリフ量からの目安です。境界をドラッグして合わせてください。</p>{allocationSuggestions.length>1&&<details className="allocation-details"><summary>ページ全体の配分案</summary>{allocationSuggestions.map(item=>{const panel=panelReadingOrder.find(p=>p.id===item.panelId);return panel?<div key={item.panelId} className={`allocation-row ${item.panelId===selectedPanel.id?'selected':''}`}><span>{panelLabel(panel)}</span><strong>{Math.round(item.currentShare*100)}% → {Math.round(item.suggestedShare*100)}%</strong><span>{item.characters}字</span></div>:null;})}</details>}</>:<p className="hint">タイトル帯はセリフ配分の対象外です。高さはタイトルの見え方で決めてください。</p>}<button className="action-button" disabled={!selectedPanelMovableBubbles} onClick={()=>repositionPanelBubbles(selectedPanel)}>吹き出しを角へ寄せ直す</button><p className="hint">顔検出ではなく、コマ中央上寄りを避ける配置です。ロック中と枠なし文字は動かしません。</p></>}</section><section className="property-section"><label>色・枠線</label><div className="field-row"><label>背景色</label><span className="style-control"><select aria-label="このコマ内の背景色" value={selectedPanel.fill===undefined?'default':(selectedPanel.fill==='none'||selectedPanel.fill?.startsWith('tone')||selectedPanel.fill==='#ffffff'||selectedPanel.fill==='#000000'||selectedPanel.fill==='#808080'?selectedPanel.fill:'custom')} onChange={e=>{const value=e.target.value;if(value==='custom')return;updatePanelStyle(selectedPanel.id,{fill:value==='default'?undefined:value});}}><option value="default">ページ共通の設定に従う</option><option value="none">なし（透明）</option><option value="tone-light">トーン（薄い）</option><option value="tone">トーン（標準）</option><option value="tone-dark">トーン（濃い）</option><option value="#ffffff">白</option><option value="#000000">黒</option><option value="#808080">グレー</option><option value="custom">カスタム</option></select><input type="color" aria-label="このコマ内の背景色（カスタム）" value={panelFill(selectedPanel)==='none'||panelFill(selectedPanel).startsWith('tone')?'#ffffff':panelFill(selectedPanel)} onChange={e=>updatePanelStyle(selectedPanel.id,{fill:e.target.value})}/></span></div><div className="field-row"><label>枠線の色</label><span className="style-control"><input type="color" aria-label="このコマの枠線の色" value={panelFrameColor(selectedPanel)} onChange={e=>updatePanelStyle(selectedPanel.id,{borderColor:e.target.value})}/><button className="mini-button" onClick={()=>updatePanelStyle(selectedPanel.id,{borderColor:undefined})}>既定</button></span></div><div className="field-row"><label>枠線の太さ</label><span className="style-control"><NumberField ariaLabel="このコマの枠線の太さ" min={0} max={50} step={1} value={selectedPanel.borderWidth??panelBorder.width} onCommit={v=>updatePanelStyle(selectedPanel.id,{borderWidth:v})}/><span className="unit">px</span><button className="mini-button" onClick={()=>updatePanelStyle(selectedPanel.id,{borderWidth:undefined})}>既定</button></span></div><div className="field-row"><label>枠線</label><select aria-label="このコマの枠線表示" value={selectedPanel.borderVisible===undefined?'default':selectedPanel.borderVisible?'show':'hide'} onChange={e=>updatePanelStyle(selectedPanel.id,{borderVisible:e.target.value==='default'?undefined:e.target.value==='show'})}><option value="default">ページ共通の設定に従う</option><option value="show">表示</option><option value="hide">なし</option></select></div><div className="field-row"><label>枠線の種類</label><select aria-label="このコマの枠線の種類" value={selectedPanel.borderStyle??'default'} onChange={e=>updatePanelStyle(selectedPanel.id,{borderStyle:e.target.value==='default'?undefined:e.target.value as Panel['borderStyle']})}><option value="default">ページ共通の設定に従う</option><option value="solid">実線</option><option value="dashed">破線</option><option value="double">二重線</option><option value="rounded">角丸</option></select></div><button className="action-button" onClick={()=>applyPanelStyleToAll(selectedPanel)}>このコマの見た目を全コマに適用</button><button className="action-button" onClick={()=>updatePanelStyle(selectedPanel.id,{fill:undefined,borderColor:undefined,borderWidth:undefined,borderVisible:undefined,borderStyle:undefined})}>見た目をページ既定に戻す</button></section><details className="property-section"><summary>コマのレイヤー</summary><div className="panel-layer-list">{[...groupLayerEntries(images,bubbles,selectedPanel.id)].reverse().filter(entry=>entry.kind==='borders'?[...images,...bubbles].some(item=>item.panelId===selectedPanel.id):true).map(entry=>{if(entry.kind==='borders')return <div key="borders" className="layer-row layer-row-borders"><span className="layer-type layer-type-borders">枠</span><span className="layer-name">コマ枠</span><div className="layer-btns"><button className="layer-btn" onClick={()=>setPanelBorder({...panelBorder,visible:!panelBorder.visible})}>{panelBorder.visible?'非表示':'表示'}</button></div></div>;const item=[...images,...bubbles].find(i=>i.id===entry.id)!;const im=images.find(i=>i.id===entry.id);return <div key={entry.id} className="layer-row" onClick={()=>{setSelected(entry.id);setSelectedPanelId(null);}}><span className="layer-name">{im?.backgroundFixed?'背景：':''}{im?(im.name||'画像'):layerLabel(entry)}{item.locked?'（ロック中）':''}</span><div className="layer-btns"><button className="layer-btn" onClick={e=>{e.stopPropagation();setLayerFlag(entry.id,{hidden:!item.hidden});}}>{item.hidden?'表示':'非表示'}</button><button className="layer-btn" onClick={e=>{e.stopPropagation();setLayerFlag(entry.id,{locked:!item.locked});}}>{item.locked?'解除':'ロック'}</button></div></div>;})}{!images.some(i=>i.panelId===selectedPanel.id)&&<p className="hint">このコマにはまだ画像がありません。画像を追加すると、背景と前素材を重ねられます。</p>}</div><p className="hint">画像はコマの形状でマスクされます。結合すると境界が消えて1つのコマになり、画像は読み順で先のコマへ移ります。</p></details></>}
        {image&&<><section className="property-section"><label>配置</label><div className="button-grid"><button className="action-button" onClick={()=>fitImage('cover')} disabled={!image.panelId}>コマに合わせる</button><button className="action-button" onClick={()=>fitImage('contain')} disabled={!image.panelId}>コマ内に収める</button></div>{image.panelId&&!image.backgroundFixed&&<><span className="property-sublabel">コマ内配置</span><div className="button-grid button-grid-3"><button className="action-button" onClick={()=>alignPanelImage('left')}>左に配置</button><button className="action-button" onClick={()=>alignPanelImage('center')}>中央に配置</button><button className="action-button" onClick={()=>alignPanelImage('right')}>右に配置</button></div></>}<span className="property-sublabel">所属コマ</span><select value={image.panelId??''} onChange={e=>updateImagePanel(e.target.value)}><option value="">コマ外（マスクなし）</option>{panelReadingOrder.map(p=><option key={p.id} value={p.id}>{panelLabel(p)}</option>)}</select>{!image.panelId&&<><span className="property-sublabel">コマ外配置</span><div className="button-grid button-grid-3"><button className="action-button" onClick={()=>alignSelectedSprite('left')}>左に配置</button><button className="action-button" onClick={()=>alignSelectedSprite('center')}>中央に配置</button><button className="action-button" onClick={()=>alignSelectedSprite('right')}>右に配置</button></div></>}</section><details className="property-section"><summary>画像の操作</summary><div className="button-grid"><button className="action-button" onClick={()=>{replaceModeRef.current='frame';replaceRef.current?.click();}}>画像を差し替え</button><button className="action-button" onClick={()=>{replaceModeRef.current='keepRect';replaceRef.current?.click();}}>位置・サイズ保持で差し替え</button><button className="action-button" onClick={toggleImageFlip}>左右反転{image.flipX?'（反転中）':''}</button><button className="action-button" onClick={duplicateImagePlacement}><ImagePlus size={15}/> 別コマにも配置</button>{image.panelId&&<button className="action-button" onClick={toggleBackgroundFixed}>{image.backgroundFixed?'背景固定を解除':'コマ背景として固定'}</button>}</div><p className="hint">コマを選ぶと、元画像を変更せずに表示範囲だけをクリッピングします。コマ外の画像はドラッグ時に下辺と左・中央・右へ吸着します。画像に覆われたコマはAlt+クリックで選択できます。</p></details></>}
        {effect&&<section className="property-section"><label>{EFFECT_LABELS[effect.kind]}</label>
          <div className="field-row"><label>本数</label><span className="style-control"><input type="range" aria-label="効果線の本数" min="8" max="200" step="2" value={effect.density??60} onChange={e=>updateEffect({density:Number(e.target.value)})}/><span className="range-value">{effect.density??60}</span></span></div>
          {effect.kind==='concentration'?<div className="field-row"><label>中心の空き</label><span className="style-control"><input type="range" aria-label="中心の空き" min="0.05" max="0.85" step="0.01" value={effect.innerRadius??0.32} onChange={e=>updateEffect({innerRadius:Number(e.target.value)})}/><span className="range-value">{Math.round((effect.innerRadius??0.32)*100)}%</span></span></div>
          :<div className="field-row"><label>角度</label><span className="style-control"><input type="range" aria-label="流線の角度" min="-90" max="90" step="1" value={effect.angle??0} onChange={e=>updateEffect({angle:Number(e.target.value)})}/><span className="range-value">{effect.angle??0}°</span></span></div>}
          <div className="field-row"><label>線の太さ</label><span className="style-control"><input type="range" aria-label="効果線の太さ" min="0.5" max="8" step="0.5" value={effect.lineWidth??2} onChange={e=>updateEffect({lineWidth:Number(e.target.value)})}/><span className="range-value">{effect.lineWidth??2}</span></span></div>
          <div className="field-row"><label>色</label><input type="color" aria-label="効果線の色" value={effect.color??'#111111'} onChange={e=>updateEffect({color:e.target.value})}/></div>
          <div className="field-row"><label>不透明度</label><input type="range" aria-label="効果線の不透明度" min="0.1" max="1" step="0.05" value={effect.opacity??1} onChange={e=>updateEffect({opacity:Number(e.target.value)})}/></div>
          <button className="action-button" onClick={()=>updateEffect({seed:Math.random()})}>線の並びを変える</button>
          <p className="hint">ドラッグで移動、四隅のハンドルで範囲を変えられます。コマに属する効果線はコマの形で切り取られます。</p>
        </section>}
        {(bubble||image||effect)&&<div className="property-bottom"><button className="delete-button" onClick={remove}><Trash2 size={15}/> 選択要素を削除</button></div>}
      </aside>}
    </div>
    <input ref={projectRef} type="file" accept="application/json,.json" hidden onChange={e=>{const f=e.target.files?.[0];if(f)load(f);e.currentTarget.value='';}}/><input ref={imageRef} type="file" accept="image/*" multiple hidden onChange={e=>{if(e.target.files?.length)void addImageFiles(e.target.files,pendingPanelIdRef.current);e.currentTarget.value='';}}/><input ref={folderRef} type="file" accept="image/*" multiple hidden {...({webkitdirectory:''} as Record<string,string>)} onChange={e=>{if(e.target.files?.length)void addAssetsOnly(e.target.files);e.currentTarget.value='';}}/><input ref={replaceRef} type="file" accept="image/*" hidden onChange={e=>{const f=e.target.files?.[0];if(f)void replaceSelectedImage(f);e.currentTarget.value='';}}/>
  </div>;
}
function Tool({active,icon,label,title,onClick}:{active:boolean;icon:ReactNode;label:string;title?:string;onClick:()=>void}){return <button className={`rail-tool ${active?'active':''}`} title={title} onClick={onClick}>{icon}<span>{label}</span></button>;}
function NumberField({value,onCommit,min,max,step,ariaLabel,disabled}:{value:number;onCommit:(value:number)=>void;min?:number;max?:number;step?:number;ariaLabel?:string;disabled?:boolean}){
  const [draft,setDraft]=useState<string|null>(null);
  // Round through the step grid so float artifacts (1.5499999…) never
  // reach the field or the stored value.
  const decimals=step&&step<1?Math.min(6,Math.ceil(-Math.log10(step))):0;
  const clean=(n:number)=>{const rounded=step?Math.round(n/step)*step:n;return Number(rounded.toFixed(decimals));};
  const commit=()=>{if(draft===null)return;const parsed=Number(draft);setDraft(null);if(!Number.isFinite(parsed))return;const clamped=Math.max(min??-Infinity,Math.min(max??Infinity,parsed));onCommit(clean(clamped));};
  const bump=(dir:number)=>{const next=Math.max(min??-Infinity,Math.min(max??Infinity,clean(value)+(step??1)*dir));setDraft(null);onCommit(clean(next));};
  return <span className="number-field"><input type="number" aria-label={ariaLabel} disabled={disabled} min={min} max={max} step={step} value={draft??String(clean(value))} onFocus={e=>{setDraft(String(clean(value)));e.currentTarget.select();}} onChange={e=>setDraft(e.target.value)} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter'){commit();e.currentTarget.blur();}if(e.key==='Escape'){setDraft(null);e.currentTarget.blur();}}}/><span className="number-stepper"><button type="button" aria-label={`${ariaLabel??'数値'}を増やす`} disabled={disabled} onMouseDown={e=>e.preventDefault()} onClick={()=>bump(1)}>▲</button><button type="button" aria-label={`${ariaLabel??'数値'}を減らす`} disabled={disabled} onMouseDown={e=>e.preventDefault()} onClick={()=>bump(-1)}>▼</button></span></span>;
}
