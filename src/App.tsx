import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ArrowDownToLine, FileImage, FolderOpen, ImagePlus, Layers, MessageCircle, Redo2, Scissors, Trash2, Undo2, ZoomIn, ZoomOut, LayoutGrid, Files, X, Eye, EyeOff, Lock, Unlock, Image as ImageIcon} from 'lucide-react';
import { pointsToPath, snapSplitLine } from './core/geometry';
import { buildPanelTopology, mergeTopologyEdge, moveTopologyBoundary, panelNeighbors, splitPanelTopology, topologyToPanels, validatePanelTopology } from './core/topology';
import { bubbleDoubleFramePath, bubbleOutlinePath, defaultTailMetrics, effectiveTailLength, tailPointForLength, tailTip, clampTailPoint, thoughtTailCircles, shoutRadii } from './core/bubbles';
import { FONT_OPTIONS, glyphFontFamily } from './core/fonts';
import { effectiveZ, layerEntries, movedZ } from './core/layers';
import { DEFAULT_PANEL_BORDER, normalizeProject, normalizeProjectWithReport, replaceImageAsset, splitPanelImagePlacements } from './core/project';
import { fitBubbleToText, bubbleTextBox, requiredBubbleExtent, layoutBubbleText } from './core/text-layout';
import { PAGE_PRESETS, PAGE_SIZE_MAX, PAGE_SIZE_MIN, resizePageContents } from './core/page';
import { alignSprite, clampPan, containFit, coverFit, groundedPlacement, handlePositions, panelBounds, panelDisplayBounds, panelDisplayPolygon, pointInPlacement, remapImagesForPanelChange, remapImageToBounds, scaleFromHandle, snapSprite, spritePlacement, zoomAtPoint, type HandleId, type SpritePosition } from './core/image-placement';
import { clearAutosave, loadAutosave, saveAutosave, type AutosaveRecord } from './core/autosave';
import { PAGE_H, PAGE_W, uid, type Bubble, type ImageAsset, type ImageItem, type PageData, type Panel, type PanelBorderSettings, type PanelTopology, type Point, type Project } from './core/types';
import { createBlankPage, duplicatePage } from './core/pages';
import { createZip, type ZipEntry } from './core/zip';
import { applyPresetToPage, PANEL_PRESETS, presetPanels, readingOrderPanels, suggestPresetImageAssignments, type PanelPreset } from './core/presets';

const initialPanel: Panel = { id: 'panel-root', points: [{x:0,y:0},{x:PAGE_W,y:0},{x:PAGE_W,y:PAGE_H},{x:0,y:PAGE_H}], strokeWidth: 5 };
type Tool = 'select'|'split'|'image'|'bubble'|'text';
const BUBBLE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><path d="M14 3c6 0 11 4.2 11 9.4S20 21.8 14 21.8c-1.2 0-2.4-.2-3.5-.5L5 25l1.2-4.6C4 18.6 3 15.7 3 12.4 3 7.2 8 3 14 3z" fill="white" stroke="#17191d" stroke-width="1.6"/></svg>')}") 6 6, crosshair`;
type HistoryEntry = { kind:'page'; pageId:string; page:PageData } | { kind:'structure'; pages:PageData[]; currentPageId:string };
const initialPage: PageData = { id:'page-1', page:{width:PAGE_W,height:PAGE_H,background:'transparent',panelBorder:{...DEFAULT_PANEL_BORDER,gutter:12}}, panels:[initialPanel], images:[], bubbles:[], topology:buildPanelTopology([initialPanel],{width:PAGE_W,height:PAGE_H}).topology };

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
// wobbled. `size` is the placed size on the page; the preview is the same
// shape scaled down, so what you pick is what lands on the canvas.
type BubbleCatalogItem = {
  name: string; kind: Bubble['kind'];
  size: [number, number];
  /** Tail direction (not normalized), or null for a tailless bubble. */
  tail: [number, number] | null; tailLength: number;
  vertical?: boolean; preset?: Partial<Bubble>;
};
const BUBBLE_CATALOG: BubbleCatalogItem[] = [
  {name:'丸',kind:'oval',size:[190,240],tail:[-0.55,0.84],tailLength:80,preset:{wobble:0.9,wobbleSeed:1.2,tailWidth:26,tailCurve:0.12}},
  {name:'丸・右下',kind:'oval',size:[210,210],tail:[0.62,0.78],tailLength:60,preset:{wobble:0.9,wobbleSeed:3.4,tailWidth:26,tailCurve:-0.12}},
  {name:'四角',kind:'rect',size:[180,240],tail:[1,0.28],tailLength:62,preset:{wobble:0.55,wobbleSeed:2.1,tailWidth:24}},
  {name:'六角',kind:'hex',size:[350,175],tail:[0,1],tailLength:36,vertical:false,preset:{wobble:0.65,wobbleSeed:0.7,tailWidth:22}},
  {name:'角丸',kind:'rounded',size:[270,150],tail:[0.28,1],tailLength:54,vertical:false,preset:{wobble:0.7,wobbleSeed:4.6,tailWidth:26,tailCurve:0.1}},
  {name:'タグ',kind:'tag',size:[175,245],tail:[1,0.38],tailLength:58,preset:{wobble:0.65,wobbleSeed:5.3,tailWidth:24}},
  {name:'丸・とげなし',kind:'oval',size:[185,235],tail:null,tailLength:0,preset:{wobble:0.9,wobbleSeed:2.8,tailHidden:true}},
  {name:'四角・とげなし',kind:'rect',size:[185,235],tail:null,tailLength:0,preset:{wobble:0.5,wobbleSeed:1.6,tailHidden:true}},
  {name:'二重線',kind:'oval',size:[175,245],tail:[-0.5,0.87],tailLength:72,preset:{wobble:0.85,wobbleSeed:0.4,doubleFrame:true,tailWidth:24}},
  {name:'雲・小',kind:'cloud',size:[215,165],tail:[-0.35,1],tailLength:30,preset:{wobble:0.45,wobbleSeed:3.9,cloudBumps:7,tailWidth:18}},
  {name:'雲・大',kind:'cloud',size:[370,205],tail:[0.3,1],tailLength:38,vertical:false,preset:{wobble:0.45,wobbleSeed:1.9,cloudBumps:11,tailWidth:20}},
  {name:'心の声',kind:'cloud',size:[215,200],tail:[-0.62,0.78],tailLength:108,preset:{wobble:0.45,wobbleSeed:4.2,cloudBumps:10,thoughtTail:true}},
  {name:'心の声・丸',kind:'oval',size:[185,185],tail:[0.72,0.7],tailLength:96,preset:{wobble:0.8,wobbleSeed:5.8,thoughtTail:true}},
  {name:'叫び・大',kind:'shout',size:[370,255],tail:[0.45,0.89],tailLength:54,vertical:false,preset:{wobble:0.55,wobbleSeed:2.4,shoutSpikes:17,shoutOuter:1,shoutInner:0.56,tailWidth:26}},
  {name:'叫び・小',kind:'shout',size:[215,185],tail:[-0.5,0.86],tailLength:46,preset:{wobble:0.55,wobbleSeed:0.9,shoutSpikes:13,shoutOuter:1,shoutInner:0.66,tailWidth:22}},
  {name:'叫び・縦',kind:'shout',size:[185,260],tail:[0.85,0.53],tailLength:52,preset:{wobble:0.55,wobbleSeed:3.1,shoutSpikes:15,shoutOuter:1,shoutInner:0.62,tailWidth:22}},
];

function catalogTailTip(cx:number,cy:number,width:number,height:number,tail:[number,number],length:number):Point{
  const distance=Math.hypot(tail[0],tail[1])||1;
  const ux=tail[0]/distance,uy=tail[1]/distance;
  const rx=width/2,ry=height/2;
  const radius=1/Math.sqrt((ux*ux)/(rx*rx)+(uy*uy)/(ry*ry));
  return {x:cx+ux*(radius+length),y:cy+uy*(radius+length)};
}

function bubbleFromCatalog(item:BubbleCatalogItem,p:Point,panelId:string|null):Bubble{
  const [width,height]=item.size;
  const tip=item.tail?catalogTailTip(p.x,p.y,width,height,item.tail,item.tailLength):{x:p.x,y:p.y+height/2+40};
  return {
    id:uid(),x:p.x-width/2,y:p.y-height/2,width,height,
    tailX:tip.x,tailY:tip.y,text:'文字を入力',fontSize:28,
    vertical:item.vertical??true,kind:item.kind,panelId,
    fontFamily:'Noto Sans JP',lineSpacing:1.55,...item.preset,
  };
}

function textOnlyBubble(p:Point,panelId:string|null):Bubble{
  return {
    id:uid(),x:p.x-100,y:p.y-35,width:200,height:70,
    tailX:p.x,tailY:p.y+45,text:'文字',fontSize:30,vertical:false,kind:'oval',
    fill:'none',strokeWidth:0,tailHidden:true,panelId,
    fontFamily:'Noto Sans JP',lineSpacing:1.55,
    textStrokeColor:'#ffffff',textStrokeWidth:4,
  };
}

// Preview geometry for one catalog item: the placed shape scaled to fit
// its cell, with a viewBox that also covers the tail and frame overflow.
function catalogPreview(item:BubbleCatalogItem):{bubble:Bubble;viewBox:string}{
  const maxWidth=78,maxHeight=82;
  const scale=Math.min(maxWidth/item.size[0],maxHeight/item.size[1]);
  const width=item.size[0]*scale,height=item.size[1]*scale;
  const tip=item.tail?catalogTailTip(width/2,height/2,width,height,item.tail,item.tailLength*scale):{x:width/2,y:height/2};
  const bubble:Bubble={
    id:'preview',x:0,y:0,width,height,tailX:tip.x,tailY:tip.y,
    text:'',fontSize:20,vertical:false,kind:item.kind,...item.preset,
    tailWidth:(item.preset?.tailWidth??28)*scale,
  };
  const pad=item.kind==='shout'?15:item.preset?.doubleFrame?9:6;
  const minX=Math.min(-pad,tip.x-6),minY=Math.min(-pad,tip.y-6);
  const maxX=Math.max(width+pad,tip.x+6),maxY=Math.max(height+pad,tip.y+6);
  return {bubble,viewBox:`${minX.toFixed(1)} ${minY.toFixed(1)} ${(maxX-minX).toFixed(1)} ${(maxY-minY).toFixed(1)}`};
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

export default function App() {
  const [tool,setTool] = useState<Tool>('select');
  const [pages,setPages] = useState<PageData[]>([initialPage]);
  const [currentPageId,setCurrentPageId] = useState(initialPage.id);
  const currentPage = pages.find(p=>p.id===currentPageId) ?? pages[0];
  const currentPageIndex = Math.max(0,pages.findIndex(p=>p.id===currentPage.id));
  const panels = currentPage.panels;
  const images = currentPage.images;
  const bubbles = currentPage.bubbles;
  const topology = currentPage.topology!;
  const pageSize = {width:currentPage.page.width,height:currentPage.page.height};
  const background = currentPage.page.background;
  const panelBorder: PanelBorderSettings = currentPage.page.panelBorder ?? DEFAULT_PANEL_BORDER;
  const updateCurrentPage = (patch:Partial<PageData>|((p:PageData)=>Partial<PageData>)) => setPages(prev=>prev.map(p=>p.id===currentPageId?{...p,...(typeof patch==='function'?(patch as (p:PageData)=>Partial<PageData>)(p):patch)}:p));
  const setPanels = (v:Panel[]|((prev:Panel[])=>Panel[])) => updateCurrentPage(p=>({panels:typeof v==='function'?(v as (prev:Panel[])=>Panel[])(p.panels):v}));
  const setImages = (v:ImageItem[]|((prev:ImageItem[])=>ImageItem[])) => updateCurrentPage(p=>({images:typeof v==='function'?(v as (prev:ImageItem[])=>ImageItem[])(p.images):v}));
  const setBubbles = (v:Bubble[]|((prev:Bubble[])=>Bubble[])) => updateCurrentPage(p=>({bubbles:typeof v==='function'?(v as (prev:Bubble[])=>Bubble[])(p.bubbles):v}));
  const setTopology = (v:PanelTopology) => updateCurrentPage({topology:v});
  const setPageSize = (v:{width:number;height:number}) => updateCurrentPage(p=>({page:{...p.page,width:v.width,height:v.height}}));
  const setBackground = (v:string|((prev:string)=>string)) => updateCurrentPage(p=>({page:{...p.page,background:typeof v==='function'?(v as (prev:string)=>string)(p.page.background):v}}));
  const setPanelBorder = (v:PanelBorderSettings|((prev:PanelBorderSettings)=>PanelBorderSettings)) => updateCurrentPage(p=>({page:{...p.page,panelBorder:typeof v==='function'?(v as (prev:PanelBorderSettings)=>PanelBorderSettings)(p.page.panelBorder??DEFAULT_PANEL_BORDER):v}}));
  const [customSize,setCustomSize] = useState({width:PAGE_W,height:PAGE_H});
  const canvasScrollRef = useRef<HTMLDivElement|null>(null);
  const [assets,setAssets] = useState<ImageAsset[]>([]);

  const [selected,setSelected] = useState<string|null>(null);
  const [panningId,setPanningId] = useState<string|null>(null);
  const [groupingId,setGroupingId] = useState<string|null>(null);
  const [collapsedPanels,setCollapsedPanels] = useState<Set<string>>(new Set());
  const [selectedPanelId,setSelectedPanelId] = useState<string|null>(null);
  const pendingPanelIdRef = useRef<string|null>(null);
  const [recoveryRecord,setRecoveryRecord] = useState<AutosaveRecord|null>(null);
  const [autosaveReady,setAutosaveReady] = useState(false);
  const [recoveryResolved,setRecoveryResolved] = useState(false);
  const [recoveryCorrupted,setRecoveryCorrupted] = useState(false);
  const autosaveFailedRef = useRef(false);
  const [hasUserEdited,setHasUserEdited] = useState(false);
  const [zoom,setZoom] = useState(.62);
  const [exportScale,setExportScale] = useState(2);
  const [exportMenuOpen,setExportMenuOpen] = useState(false);
  const [frameHalo,setFrameHalo]=useState(false);
  const [history,setHistory] = useState<HistoryEntry[]>([]);
  const [future,setFuture] = useState<HistoryEntry[]>([]);
  const [splitStart,setSplitStart] = useState<Point|null>(null);
  const [splitEnd,setSplitEnd] = useState<Point|null>(null);
  const [notice,setNotice] = useState('準備完了');
  const svgRef = useRef<SVGSVGElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const replaceModeRef = useRef<'frame'|'keepRect'>('frame');
  const replaceRef = useRef<HTMLInputElement>(null);
  const projectRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{id:string;start:Point;x:number;y:number;before:PageData}|null>(null);
  const boundaryDragRef = useRef<{id:string;start:Point;before:PanelTopology;beforePanels:PageData}|null>(null);
  const tailDragRef = useRef<{id:string;start:Point;tailX:number;tailY:number;tailIndex:number;before:PageData}|null>(null);
  const scaleDragRef = useRef<{id:string;handle:HandleId;before:PageData}|null>(null);
  const wheelBurstRef = useRef<{active:boolean;timer:number|undefined}>({active:false,timer:undefined});
  const snapshot = ():HistoryEntry => ({kind:'page',pageId:currentPageId,page:currentPage});
  const structureSnapshot = ():HistoryEntry => ({kind:'structure',pages,currentPageId});
  const restorePanels = (value:Panel[]) => { setPanels(value); setTopology(buildPanelTopology(value,pageSize).topology); };
  const commit = (next:{panels:Panel[];images:ImageItem[];bubbles:Bubble[]}) => { setHistory(h=>[...h.slice(-49),snapshot()]); setFuture([]); if(next.panels!==panels)restorePanels(next.panels);else setPanels(next.panels); setImages(next.images); setBubbles(next.bubbles); setHasUserEdited(true); };
  const commitElements = (next:{images:ImageItem[];bubbles:Bubble[]}) => { setHistory(h=>[...h.slice(-49),snapshot()]); setFuture([]); setImages(next.images); setBubbles(next.bubbles); setHasUserEdited(true); };
  const commitTopology = (nextTopology:PanelTopology,nextImages:ImageItem[]) => { const nextPanels=topologyToPanels(nextTopology,5,panels); setHistory(h=>[...h.slice(-49),snapshot()]); setFuture([]); setTopology(nextTopology); setPanels(nextPanels); setImages(nextImages); setHasUserEdited(true); };
  const project:Project = useMemo(()=>({version:3,pages,assets:assets.filter(asset=>pages.some(pg=>pg.images.some(image=>image.assetId===asset.id)))}),[pages,assets]);
  const clientPoint = (clientX:number,clientY:number):Point => {
    const svg=svgRef.current; if(!svg) return {x:0,y:0};
    const p=svg.createSVGPoint(); p.x=clientX; p.y=clientY;
    const matrix=svg.getScreenCTM(); if(!matrix) return {x:0,y:0};
    const q=p.matrixTransform(matrix.inverse()); return {x:q.x,y:q.y};
  };
  const point = (e:PointerEvent<SVGSVGElement>):Point => clientPoint(e.clientX,e.clientY);
  const pointInPanel = (panel:Panel,p:Point) => {
    let inside=false;
    for(let i=0,j=panel.points.length-1;i<panel.points.length;j=i++){
      const a=panel.points[i],b=panel.points[j];
      if(((a.y>p.y)!==(b.y>p.y))&&(p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x))inside=!inside;
    }
    return inside;
  };
  const gutter = panelBorder.gutter ?? 0;
  const panelFill = (panel:Panel) => panel.fill ?? panelBorder.fill ?? 'none';
  const panelFrameColor = (panel:Panel) => panel.borderColor ?? panelBorder.color;
  const panelFrameWidth = (panel:Panel) => panel.borderWidth ?? panelBorder.width;
  const panelFrameVisible = (panel:Panel) => panel.borderVisible ?? panelBorder.visible;
  const updatePanelStyle = (panelId:string,patch:Partial<Panel>) => {
    commit({panels:panels.map(panel=>panel.id===panelId?{...panel,...patch}:panel),images,bubbles});
  };
  const displayBoundsOf = (panel:Panel) => gutter>0 ? panelDisplayBounds(topology,panel.id,gutter) : panelBounds(panel.points);
  const displayPolygonOf = (panel:Panel) => gutter>0 ? panelDisplayPolygon(topology,panel.id,gutter) : panel.points;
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
    const next=Math.max(.28,Math.min(1.2,Math.min((el.clientWidth-48)/size.width,(el.clientHeight-48)/size.height)));
    setZoom(Math.round(next*100)/100);
  };
  const resizePage = (nextSize:{width:number;height:number}) => {
    if(nextSize.width===pageSize.width&&nextSize.height===pageSize.height)return;
    const resized=resizePageContents(panels,images,bubbles,pageSize,nextSize,gutter);
    setHistory(h=>[...h.slice(-49),snapshot()]);setFuture([]);setPageSize(nextSize);setCustomSize(nextSize);setPanels(resized.panels);setTopology(resized.topology);setImages(resized.images);setBubbles(resized.bubbles);setHasUserEdited(true);setNotice('ページサイズを変更しました');fitZoom(nextSize);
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
  const applyCustomSize = () => {
    const width=Math.round(customSize.width),height=Math.round(customSize.height);
    if(!Number.isFinite(width)||!Number.isFinite(height)||width<PAGE_SIZE_MIN||width>PAGE_SIZE_MAX||height<PAGE_SIZE_MIN||height>PAGE_SIZE_MAX){setNotice(`ページサイズは${PAGE_SIZE_MIN}〜${PAGE_SIZE_MAX}pxで指定してください`);return;}
    resizePage({width,height});
  };
  const nearestBoundary = (p:Point) => {
    const vertices=new Map(topology.vertices.map(v=>[v.id,v]));
    let best:{id:string;distance:number}|null=null;
    for(const edge of topology.edges){
      const boundary=topology.boundaries.find(b=>b.id===edge.boundaryId);
      if(!boundary||boundary.fixed)continue;
      const a=vertices.get(edge.startVertexId),b=vertices.get(edge.endVertexId);
      if(!a||!b)continue;
      const dx=b.x-a.x,dy=b.y-a.y,len2=dx*dx+dy*dy;
      const t=len2?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/len2)):0;
      const distance=Math.hypot(p.x-(a.x+t*dx),p.y-(a.y+t*dy));
      if(distance<=12/zoom&&(!best||distance<best.distance))best={id:boundary.id,distance};
    }
    return best?.id??null;
  };
  const makeBubble = (p:Point,isText:boolean):Bubble => {
    const panelId=panels.find(panel=>pointInPanel(panel,p))?.id??null;
    const b=isText?textOnlyBubble(p,panelId):bubbleFromCatalog(pendingBubble,p,panelId);
    if(bubbleInside&&b.panelId){const panel=panels.find(item=>item.id===b.panelId);if(panel){const bd=displayBoundsOf(panel);const m=8;b.x=Math.max(bd.left+m,Math.min(bd.right-b.width-m,b.x));b.y=Math.max(bd.top+m,Math.min(bd.bottom-b.height-m,b.y));}}
    return b;
  };
  const onDown = (e:PointerEvent<SVGSVGElement>) => {
    const p=point(e);
    if(tool==='select'){
      const boundaryId=nearestBoundary(p);
      if(boundaryId){boundaryDragRef.current={id:boundaryId,start:p,before:topology,beforePanels:currentPage};e.currentTarget.setPointerCapture(e.pointerId);setNotice('境界線をドラッグしてコマの幅を調整');return;}
    }
    if(tool==='split'){setSplitStart(p);e.currentTarget.setPointerCapture(e.pointerId);return;}
    if(tool==='bubble'||tool==='text'){
      const isText=tool==='text';
      const b=makeBubble(p,isText);
      commit({panels,images,bubbles:[...bubbles,b]});setSelected(b.id);setTool('select');setLeftTab('layers');setNotice('配置しました');return;
    }
    if(tool==='image'){pendingPanelIdRef.current=panels.find(panel=>pointInPanel(panel,p))?.id??null;imageRef.current?.click();return;}
    let hitPanel:string|null=null;
    for(const panel of panels){if(pointInPanel(panel,p)){hitPanel=panel.id;break;}}
    setSelectedPanelId(hitPanel);setSelected(null);
  };
  const loadAsset = (file:File):Promise<ImageAsset> => new Promise((resolve,reject)=>{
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
      resolve({id:uid(),src:String(reader.result),name:file.name,width:img.naturalWidth||img.width,height:img.naturalHeight||img.height,hasAlpha});
    };img.onerror=()=>reject(new Error('画像を読み込めません'));img.src=String(reader.result);};
    reader.onerror=()=>reject(new Error('画像を読み込めません'));
    reader.readAsDataURL(file);
  });
  const loadImageItem = async (file:File,targetPanel:Panel|undefined,panelImageCount=0):Promise<{asset:ImageAsset;item:ImageItem}> => {
    const asset=await loadAsset(file);
    const aspect=asset.width/asset.height;
    // First image in a panel covers it (the Instagram Layout default).
    // Later images layer inside the panel: a cutout with transparency is
    // grounded on the panel's bottom edge as front material, an opaque
    // image becomes the panel background under the existing layers.
    let placement;let coverMode:boolean|undefined;let backgroundFixed:boolean|undefined;let zIndex:number|undefined;
    if(targetPanel){
      const bounds=displayBoundsOf(targetPanel);
      if(panelImageCount===0){placement=coverFit(aspect,bounds);coverMode=true;}
      else if(asset.hasAlpha){placement=groundedPlacement(aspect,bounds);}
      else{placement=coverFit(aspect,bounds);coverMode=true;backgroundFixed=true;zIndex=-1;}
    }else if(asset.hasAlpha){
      placement=spritePlacement(aspect,pageSize,'center');
    }else{
      const scale=Math.min(1,420/asset.width,620/asset.height);placement={x:190,y:210,width:asset.width*scale,height:asset.height*scale};
    }
    const item:ImageItem={id:uid(),assetId:asset.id,name:file.name,...placement,rotation:0,panelId:targetPanel?.id??null,opacity:1,keepAspectRatio:true,coverMode,backgroundFixed,zIndex};
    return {asset,item};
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
  const addImage = (file:File) => { void addImageFiles([file],pendingPanelIdRef.current); };
  const alignSelectedSprite = (position:SpritePosition) => {
    if(!image||image.locked)return;
    commitElements({images:images.map(i=>i.id===image.id?{...i,...alignSprite(i,pageSize,position)}:i),bubbles});
    setNotice(position==='left'?'左に配置しました':position==='right'?'右に配置しました':'中央に配置しました');
  };
  const addImageFiles = async (files:FileList|File[],targetPanelId:string|null) => {
    const imageFiles=[...files].filter(file=>file.type.startsWith('image/'));
    if(!imageFiles.length){setNotice('画像ファイルがありません');return;}
    const targetPanel=panels.find(p=>p.id===targetPanelId);
    try{
      const loaded:{asset:ImageAsset;item:ImageItem}[]=[];
      for(const file of imageFiles){
        const count=targetPanel?images.filter(i=>i.panelId===targetPanel.id).length+loaded.filter(entry=>entry.item.panelId===targetPanel.id).length:0;
        loaded.push(await loadImageItem(file,targetPanel,count));
      }
      setAssets(current=>[...current,...loaded.map(entry=>entry.asset)]);
      pendingPanelIdRef.current=null;
      commit({panels,images:[...images,...loaded.map(entry=>entry.item)],bubbles});
      setSelected(loaded[loaded.length-1].item.id);setSelectedPanelId(null);setTool('select');
      setNotice(imageFiles.length===1?imageFiles[0].name+' を追加しました':imageFiles.length+' 枚の画像を追加しました');
    }catch{setNotice('画像の読み込みに失敗しました');}
  };
  const onDropImages = (e:React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const p=clientPoint(e.clientX,e.clientY);
    const panel=panels.find(item=>pointInPanel(item,p));
    addImageFiles(e.dataTransfer.files,panel?.id??selectedPanelId);
  };
  useEffect(()=>{
    const onPaste=(e:ClipboardEvent)=>{
      const files=e.clipboardData?.files;
      if(!files||![...files].some(file=>file.type.startsWith('image/')))return;
      e.preventDefault();
      const selectedImage=images.find(item=>item.id===selected);
      addImageFiles(files,selectedPanelId??selectedImage?.panelId??panels[0]?.id??null);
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
    tailDragRef.current={id:b.id,start:{x:q.x,y:q.y},tailX:tip.x,tailY:tip.y,tailIndex,before:currentPage};
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const beginTailDrag = (e:PointerEvent<SVGCircleElement>,b:Bubble,tailIndex=-1) => {
    if(tool!=='select'||b.locked)return;
    e.stopPropagation();startTailDrag(e,b,tailIndex);
  };
  const beginDrag = (e:PointerEvent<SVGGElement>,id:string,x:number,y:number) => {
    // Creation tools act on the click wherever it lands, including on top
    // of an image; let the event reach the canvas handler instead.
    if(tool!=='select')return;
    e.stopPropagation();
    const lockedItem=[...images,...bubbles].find(item=>item.id===id);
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
      const boundaryId=nearestBoundary(start);
      if(boundaryId){boundaryDragRef.current={id:boundaryId,start,before:topology,beforePanels:currentPage};e.currentTarget.setPointerCapture(e.pointerId);setNotice('境界線をドラッグしてコマの幅を調整');return;}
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
  const beginScale = (e:PointerEvent<SVGCircleElement>,image:ImageItem,handle:HandleId) => {
    if(tool!=='select'||image.locked)return;
    e.stopPropagation();setSelected(image.id);setSelectedPanelId(null);setPanningId(image.id);
    scaleDragRef.current={id:image.id,handle,before:currentPage};
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e:PointerEvent<SVGSVGElement>) => {
    const p=point(e);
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
    const tailDrag=tailDragRef.current;
    if(tailDrag){const dx=p.x-tailDrag.start.x,dy=p.y-tailDrag.start.y;setBubbles(v=>v.map(b=>{if(b.id!==tailDrag.id)return b;const clamped=clampTailPoint(b,{x:tailDrag.tailX+dx,y:tailDrag.tailY+dy},{x:tailDrag.tailX,y:tailDrag.tailY});if(tailDrag.tailIndex<0)return {...b,tailX:clamped.x,tailY:clamped.y,tailLength:undefined};const extras=[...(b.extraTails??[])];extras[tailDrag.tailIndex]=clamped;return {...b,extraTails:extras};}));return;}
    const boundaryDrag=boundaryDragRef.current;
    if(boundaryDrag){
      const boundary=boundaryDrag.before.boundaries.find(item=>item.id===boundaryDrag.id);
      if(!boundary)return;
      const delta=(p.x-boundaryDrag.start.x)*boundary.normal.x+(p.y-boundaryDrag.start.y)*boundary.normal.y;
      const moved=moveTopologyBoundary(boundaryDrag.before,boundaryDrag.id,delta);
      if(moved.ok){setTopology(moved.topology);setPanels(topologyToPanels(moved.topology,5,panels));setNotice('境界を調整中');}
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
    const draggedGroup=[...d.before.images,...d.before.bubbles].find(item=>item.id===d.id)?.groupId;
    const inDragGroup=(item:{id:string;groupId?:string;locked?:boolean})=>item.id===d.id||(draggedGroup!==undefined&&item.groupId===draggedGroup&&!item.locked);
    setImages(v=>v.map(i=>{
      if(!inDragGroup(i))return i;
      const origin=d.before.images.find(item=>item.id===i.id)??i;
      const moved={...i,x:origin.x+dx,y:origin.y+dy};
      const bounds=imageBounds(i);
      if(bounds&&i.rotation===0)return {...moved,...clampPan(moved,bounds)};
      if(!i.panelId&&i.rotation===0&&i.id===d.id)return {...moved,...snapSprite(moved,pageSize,22/zoom)};
      return moved;
    }));
    setBubbles(v=>v.map(b=>{
      if(!inDragGroup(b))return b;
      const origin=d.before.bubbles.find(item=>item.id===b.id)??b;
      return {...b,x:origin.x+dx,y:origin.y+dy,tailX:origin.tailX+dx,tailY:origin.tailY+dy,extraTails:origin.extraTails?.map(t=>({x:t.x+dx,y:t.y+dy}))};
    }));
  };
  // Drags that end where they started (plain clicks, rejected boundary
  // moves) must not push history or clear the redo stack.
  const snapshotChanged = (before:PageData) => {
    const pack=(s:PageData)=>JSON.stringify({panels:s.panels,images:s.images,bubbles:s.bubbles,topology:s.topology,page:s.page});
    return pack(before)!==pack(currentPage);
  };
  const pageHistoryEntry = (page:PageData):HistoryEntry => ({kind:'page',pageId:currentPageId,page});
  const onUp = (e:PointerEvent<SVGSVGElement>) => {setPanningId(null);
    if(tool==='split'&&splitStart){split(splitStart,snapSplitLine(splitStart,point(e)).end);setSplitStart(null);setSplitEnd(null);}
    // Capture snapshots before clearing refs: state updaters run during render,
    // after this handler returns, so reading the refs inside an updater would
    // dereference null and crash the whole tree.
    const boundaryDrag=boundaryDragRef.current;
    if(boundaryDrag){boundaryDragRef.current=null;if(snapshotChanged(boundaryDrag.beforePanels)){setHistory(h=>[...h.slice(-49),pageHistoryEntry(boundaryDrag.beforePanels)]);setFuture([]);const remapped=remapImagesForPanelChange(images,boundaryDrag.beforePanels.panels,panels,boundaryDrag.beforePanels.topology,topology,gutter);if(remapped!==images)setImages(remapped);setHasUserEdited(true);setNotice('コマ境界を調整しました');}}
    const tailDrag=tailDragRef.current;
    if(tailDrag){tailDragRef.current=null;if(snapshotChanged(tailDrag.before)){setHistory(h=>[...h.slice(-49),pageHistoryEntry(tailDrag.before)]);setFuture([]);setHasUserEdited(true);setNotice('吹き出しのトゲ先端を調整しました');}}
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
          setBubbles(v=>v.map(b=>b.id===drag.id?{...b,tailX:originBubble.tailX,tailY:originBubble.tailY,extraTails:originBubble.extraTails}:b));
          if(longMove&&originBubble.tailFixed!==true)setNotice('移動に合わせてトゲの向きを元の位置に合わせました');
        }
      }
      if(snapshotChanged(drag.before)){setHistory(h=>[...h.slice(-49),pageHistoryEntry(drag.before)]);setFuture([]);setHasUserEdited(true);}
    }
    const scaleDrag=scaleDragRef.current;
    if(scaleDrag){scaleDragRef.current=null;if(snapshotChanged(scaleDrag.before)){setHistory(h=>[...h.slice(-49),pageHistoryEntry(scaleDrag.before)]);setFuture([]);setHasUserEdited(true);setNotice('画像の大きさを調整しました');}}
  };
  // Wheel over an image zooms it around the cursor, like pinching inside an
  // Instagram Layout cell. A burst of wheel events is one undo step.
  useEffect(()=>{
    const svg=svgRef.current;if(!svg)return;
    const onWheel=(e:WheelEvent)=>{
      const p=clientPoint(e.clientX,e.clientY);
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
  const remove=()=>{if(!selected)return;if([...images,...bubbles].find(item=>item.id===selected)?.locked){setNotice('ロック中は削除できません');return;}commit({panels,images:images.filter(i=>i.id!==selected),bubbles:bubbles.filter(b=>b.id!==selected)});setSelected(null);};
  
  useEffect(()=>{let cancelled=false;loadAutosave().then(record=>{if(cancelled)return;setAutosaveReady(true);if(!record){setRecoveryResolved(true);return;}setRecoveryRecord(record);let valid=false;try{valid=Number.isFinite(record.savedAt)&&typeof record.project==='object'&&record.project!==null;if(valid)normalizeProject(record.project);}catch{valid=false;}if(valid){setNotice('前回の自動保存データがあります');}else{setRecoveryCorrupted(true);setNotice('自動保存データが破損しています');}}).catch(()=>{if(!cancelled){setRecoveryResolved(true);setAutosaveReady(true);setNotice('自動保存データを読み取れませんでした');}});return()=>{cancelled=true;};},[]);
  useEffect(()=>{if(!autosaveReady||!recoveryResolved||!hasUserEdited)return;const timer=window.setTimeout(()=>{saveAutosave(project).then(()=>{if(autosaveFailedRef.current){autosaveFailedRef.current=false;setNotice('自動保存を再開しました');}}).catch((error:unknown)=>{if(autosaveFailedRef.current)return;autosaveFailedRef.current=true;const name=error instanceof Error?error.name:'';const quota=name==='QuotaExceededError'||(error instanceof Error&&/quota/i.test(error.message));setNotice(quota?'自動保存できません（ブラウザの保存容量不足）。「保存」でファイルにバックアップしてください':'自動保存に失敗しました。「保存」でファイルにバックアップしてください');});},900);return()=>window.clearTimeout(timer);},[project,autosaveReady,recoveryResolved,hasUserEdited]);
  const [leftTab,setLeftTab] = useState<'presets'|'pages'|'layers'|'text'|null>('layers');
  // Before any catalog pick, B / context-menu placement keeps the plain
  // standard oval; choosing from the catalog replaces it.
  const [pendingBubble,setPendingBubble] = useState<BubbleCatalogItem>({name:'標準',kind:'oval',size:[180,260],tail:[0,1],tailLength:150});
  const [preview,setPreview] = useState(false);
  const [editingBubbleId,setEditingBubbleId] = useState<string|null>(null);
  const [bubbleInside,setBubbleInside] = useState(true);
  const [presetModalOpen,setPresetModalOpen] = useState(false);
  useEffect(()=>{const el=canvasScrollRef.current;if(!el)return;const wrap=el.querySelector('.page-wrap') as HTMLElement|null;if(!wrap)return;el.scrollLeft=Math.max(0,(wrap.offsetWidth-el.clientWidth)/2);el.scrollTop=Math.max(0,(wrap.offsetHeight-el.clientHeight)/2);},[leftTab]);
  const presetOpen = leftTab==='presets';
  const setPresetOpen = (open:boolean|((v:boolean)=>boolean))=>{setLeftTab(prev=>{const next=typeof open==='function'?(open as (v:boolean)=>boolean)(prev==='presets'):open;return next?'presets':(prev==='presets'?null:prev);});};
  const [pendingPreset,setPendingPreset] = useState<PanelPreset|null>(null);
  const [confirmDeletePageId,setConfirmDeletePageId] = useState<string|null>(null);
  const [presetImageAssignments,setPresetImageAssignments] = useState<Record<string,number|null>>({});
  const [openSplit,setOpenSplit] = useState<string|null>(null);
  const [contextMenu,setContextMenu] = useState<{x:number;y:number;pageX:number;pageY:number;targetId:string|null;panelId:string|null}|null>(null);
  const clipboardRef = useRef<{kind:'bubble'|'image';data:Bubble|ImageItem}|null>(null);
  const nudgeSnapshotRef = useRef<HistoryEntry|null>(null);
  useEffect(()=>{if(!contextMenu)return;const onDown=(event:MouseEvent)=>{if(!(event.target as HTMLElement).closest('.context-menu'))setContextMenu(null);};window.addEventListener('mousedown',onDown);return()=>window.removeEventListener('mousedown',onDown);},[contextMenu]);
  useEffect(()=>{if(!openSplit)return;const onDown=(event:MouseEvent)=>{if(!(event.target as HTMLElement).closest('.split-button-wrap'))setOpenSplit(null);};window.addEventListener('mousedown',onDown);return()=>window.removeEventListener('mousedown',onDown);},[openSplit]);
  const updateBackground=(value:string)=>{setHistory(h=>[...h.slice(-49),snapshot()]);setFuture([]);setBackground(value);setHasUserEdited(true);};
  const updatePageBorder=(patch:Partial<PanelBorderSettings>)=>{setHistory(h=>[...h.slice(-49),snapshot()]);setFuture([]);setPanelBorder(v=>({...v,...patch}));setHasUserEdited(true);};
  useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if(e.key!=='Escape')return;if(presetModalOpen){setPresetModalOpen(false);setPendingPreset(null);}else if(exportMenuOpen){setExportMenuOpen(false);}else if(contextMenu){setContextMenu(null);}else if(openSplit){setOpenSplit(null);}else if(pendingPreset){setPendingPreset(null);setPresetImageAssignments({});}else if(presetOpen){setPresetOpen(false);}else if(groupingId){setGroupingId(null);}else if(tool!=='select'){setTool('select');}else{setSelected(null);setSelectedPanelId(null);}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[presetModalOpen,exportMenuOpen,contextMenu,openSplit,pendingPreset,presetOpen,groupingId,tool]);
  const applyPreset=(preset:PanelPreset)=>{
    let next:PageData;
    try{const assignments=pendingPreset?.id===preset.id?presetImageAssignments:suggestPresetImageAssignments(currentPage,preset);next=applyPresetToPage(currentPage,preset,uid,assignments);}catch(error){setNotice(error instanceof Error?error.message:'プリセットを適用できませんでした');return;}
    setHistory(h=>[...h.slice(-49),snapshot()]);setFuture([]);
    updateCurrentPage({panels:next.panels,topology:next.topology,images:next.images,bubbles:next.bubbles});
    setSelected(null);setSelectedPanelId(null);setGroupingId(null);setHasUserEdited(true);setPendingPreset(null);setPresetImageAssignments({});setLeftTab('layers');setPresetModalOpen(false);
    setNotice(`プリセット「${preset.name}」を適用しました（元に戻すで戻せます）`);
  };
  const requestPreset=(preset:PanelPreset)=>{
    if(panels.length>1||images.length||bubbles.length){setPresetImageAssignments(suggestPresetImageAssignments(currentPage,preset));setPendingPreset(preset);return;}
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
  useEffect(()=>{const onKeyDown=(event:KeyboardEvent)=>{const target=event.target as HTMLElement|null;const editing=target?.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(target?.tagName??'');if(editing)return;const mod=event.ctrlKey||event.metaKey;if(mod&&event.key.toLowerCase()==='z'){event.preventDefault();if(event.shiftKey)redo();else undo();return;}if(mod&&event.key.toLowerCase()==='y'){event.preventDefault();redo();return;}if(event.key==='PageDown'){event.preventDefault();const next=pages[currentPageIndex+1];if(next)switchPage(next.id);return;}if(event.key==='PageUp'){event.preventDefault();const prev=pages[currentPageIndex-1];if(prev)switchPage(prev.id);return;}if((event.key==='Delete'||event.key==='Backspace')&&selected){event.preventDefault();remove();return;}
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
    };window.addEventListener('keydown',onKeyDown);return()=>window.removeEventListener('keydown',onKeyDown);},[undo,redo,remove,selected,pages,currentPageIndex,images,bubbles]);
  useEffect(()=>{const onKeyUp=(event:KeyboardEvent)=>{if(event.key.startsWith('Arrow'))finishNudge();};window.addEventListener('keyup',onKeyUp);return()=>window.removeEventListener('keyup',onKeyUp);},[images,bubbles]);
  const download=(blob:Blob,name:string)=>{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.style.display='none';document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);};
  const save=()=>{try{download(new Blob([JSON.stringify(project,null,2)],{type:'application/json'}),'manga-project.json');setNotice('プロジェクトを保存しました');}catch{setNotice('保存に失敗しました');}};
  const applyProject=(source:unknown)=>{const {project:p,repairs}=normalizeProjectWithReport(source);const preparedPages=p.pages.map((pg,index)=>{const size={width:pg.page.width,height:pg.page.height};let nextTopology:PanelTopology;let nextPanels:Panel[];if(pg.topology){nextTopology=pg.topology;nextPanels=topologyToPanels(pg.topology,5,pg.panels);}else{nextTopology=buildPanelTopology(pg.panels,size).topology;if(validatePanelTopology(nextTopology).length)throw new Error(`ページ${index+1}のコマ割りの整合性がありません`);nextPanels=pg.panels;}return {...pg,panels:nextPanels,topology:nextTopology};});setPages(preparedPages);setCurrentPageId(preparedPages[0].id);setCustomSize({width:preparedPages[0].page.width,height:preparedPages[0].page.height});setAssets(p.assets);setHistory([]);setFuture([]);setSelected(null);setSelectedPanelId(null);setGroupingId(null);setHasUserEdited(true);setRecoveryResolved(true);setRecoveryRecord(null);setRecoveryCorrupted(false);setNotice(repairs.length?`プロジェクトを読み込みました（修復：${repairs.join('、')}）`:'プロジェクトを読み込みました');fitZoom({width:preparedPages[0].page.width,height:preparedPages[0].page.height});};
  const load=(file:File)=>{if(file.size>64*1024*1024){setNotice('ファイルが大きすぎます（64MBまで読み込めます）');return;}const r=new FileReader();r.onerror=()=>setNotice('ファイルを読み取れませんでした');r.onload=()=>{let parsed:unknown;try{parsed=JSON.parse(String(r.result));}catch{setNotice('JSONとして読み取れませんでした（ファイルが破損している可能性があります）');return;}try{applyProject(parsed);}catch(error){setNotice(`読み込めませんでした：${error instanceof Error?error.message:'不明なエラー'}`);}};r.readAsText(file);};
  const restoreRecovery=()=>{if(!recoveryRecord)return;try{applyProject(recoveryRecord.project);}catch{setNotice('自動保存データを復元できません。破棄して続行してください。');}};
  const discardRecovery=()=>{clearAutosave().then(()=>{setRecoveryRecord(null);setRecoveryCorrupted(false);setRecoveryResolved(true);setNotice('自動保存データを破棄しました');}).catch(()=>setNotice('自動保存データを破棄できませんでした'));};
  // Reads size/background from the live SVG so exporting every page in a
  // loop (switching pages between exports) cannot capture stale state:
  // the viewBox carries the page size, and a white background is already
  // a rect inside the SVG (the transparent checker is editor-only).
  const renderCurrentPng=():Promise<Blob|null>=>new Promise(resolve=>{if(!svgRef.current){resolve(null);return;}const viewBox=(svgRef.current.getAttribute('viewBox')??'').split(/\s+/).map(Number);const width=viewBox[2],height=viewBox[3];if(!width||!height){resolve(null);return;}const clone=svgRef.current.cloneNode(true) as SVGSVGElement;clone.setAttribute('xmlns','http://www.w3.org/2000/svg');clone.setAttribute('width',String(width));clone.setAttribute('height',String(height));clone.querySelectorAll('.editor-only').forEach(n=>n.remove());clone.querySelectorAll('foreignObject > div').forEach(n=>n.setAttribute('xmlns','http://www.w3.org/1999/xhtml'));const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)],{type:'image/svg+xml'}));const img=new Image();img.onload=()=>{const c=document.createElement('canvas');c.width=width*exportScale;c.height=height*exportScale;const ctx=c.getContext('2d');if(!ctx){URL.revokeObjectURL(url);resolve(null);return;}ctx.drawImage(img,0,0,c.width,c.height);c.toBlob(b=>{URL.revokeObjectURL(url);resolve(b);},'image/png');};img.onerror=()=>{URL.revokeObjectURL(url);resolve(null);};img.src=url;});
  const exportCurrentPng=async(filename:string):Promise<boolean>=>{const blob=await renderCurrentPng();if(!blob)return false;download(blob,filename);return true;};
  const exportPng=()=>{exportCurrentPng('manga-page.png').then(ok=>{if(!ok)setNotice('PNG出力に失敗しました');});};
  const [exportingAll,setExportingAll] = useState(false);
  const exportAllPng=async()=>{if(exportingAll||pages.length<2)return;setExportingAll(true);const originalId=currentPageId;const entries:ZipEntry[]=[];let failures=0;for(let i=0;i<pages.length;i++){setCurrentPageId(pages[i].id);setSelected(null);setSelectedPanelId(null);await new Promise(r=>window.setTimeout(r,180));const blob=await renderCurrentPng();if(blob)entries.push({name:`manga-page-${String(i+1).padStart(2,'0')}.png`,data:new Uint8Array(await blob.arrayBuffer())});else failures++;}setCurrentPageId(originalId);setExportingAll(false);if(entries.length)download(createZip(entries),'manga-pages.zip');setNotice(failures?`全ページPNG出力：${failures}ページ失敗しました`:'全ページのPNGをZIPで出力しました');};
  const bubble=bubbles.find(b=>b.id===selected),image=images.find(i=>i.id===selected);
  const bubbleTail=bubble?defaultTailMetrics(bubble):null;
  const shout=bubble?shoutRadii(bubble):null;
  const updateBubble=(patch:Partial<Bubble>)=>{if(!bubble||bubble.locked)return;commitElements({images,bubbles:bubbles.map(b=>b.id===bubble.id?{...b,...patch}:b)});};
  const layers=layerEntries(images,bubbles);
  const moveLayer=(id:string,direction:'up'|'down')=>{const z=movedZ(layers,id,direction);if(z===null)return;commitElements({images:images.map(i=>i.id===id?{...i,zIndex:z}:i),bubbles:bubbles.map(b=>b.id===id?{...b,zIndex:z}:b)});};
  const setLayerFlag=(id:string,patch:{hidden?:boolean;locked?:boolean})=>{commitElements({images:images.map(i=>i.id===id?{...i,...patch}:i),bubbles:bubbles.map(b=>b.id===id?{...b,...patch}:b)});};
  const placeAsset=(asset:ImageAsset)=>{
    const aspect=asset.width/asset.height;
    const maxZ=Math.max(0,...images.map((i,index)=>effectiveZ('image',index,i.zIndex)),...bubbles.map((b,index)=>effectiveZ('bubble',index,b.zIndex)));
    const panel=selectedPanelId?panels.find(p=>p.id===selectedPanelId):undefined;
    let placement;let coverMode=false;
    if(panel){placement=coverFit(aspect,displayBoundsOf(panel));coverMode=true;}
    else{placement=groundedPlacement(aspect,{left:0,top:0,right:pageSize.width,bottom:pageSize.height,width:pageSize.width,height:pageSize.height});}
    const item:ImageItem={id:uid(),assetId:asset.id,name:asset.name,x:placement.x,y:placement.y,width:placement.width,height:placement.height,rotation:0,opacity:1,panelId:panel?.id??null,keepAspectRatio:true,zIndex:maxZ+1,coverMode};
    commitElements({images:[...images,item],bubbles});setSelected(item.id);setSelectedPanelId(null);
    setNotice(panel?`「${asset.name}」をコマに配置しました`:`「${asset.name}」を配置しました`);
  };
  const duplicateElement=(id:string)=>{
    const maxZ=Math.max(0,...images.map((i,index)=>effectiveZ('image',index,i.zIndex)),...bubbles.map((b,index)=>effectiveZ('bubble',index,b.zIndex)));
    const b=bubbles.find(item=>item.id===id);
    if(b){const copy:Bubble={...b,id:uid(),x:b.x+24,y:b.y+24,tailX:b.tailX+24,tailY:b.tailY+24,extraTails:(b.extraTails??[]).map(t=>({x:t.x+24,y:t.y+24})),groupId:undefined,zIndex:maxZ+1};commitElements({images,bubbles:[...bubbles,copy]});setSelected(copy.id);setSelectedPanelId(null);return;}
    const im=images.find(item=>item.id===id);
    if(im){const copy:ImageItem={...im,id:uid(),x:im.x+24,y:im.y+24,groupId:undefined,zIndex:maxZ+1};commitElements({images:[...images,copy],bubbles});setSelected(copy.id);setSelectedPanelId(null);}
  };
  const copyElement=(id:string)=>{
    const b=bubbles.find(item=>item.id===id);
    if(b){clipboardRef.current={kind:'bubble',data:JSON.parse(JSON.stringify(b)) as Bubble};setNotice('吹き出しをコピーしました');return;}
    const im=images.find(item=>item.id===id);
    if(im){clipboardRef.current={kind:'image',data:JSON.parse(JSON.stringify(im)) as ImageItem};setNotice('画像をコピーしました');}
  };
  const pasteElement=(at?:Point)=>{
    const clip=clipboardRef.current;if(!clip){setNotice('コピーされた要素がありません');return;}
    const maxZ=Math.max(0,...images.map((i,index)=>effectiveZ('image',index,i.zIndex)),...bubbles.map((b,index)=>effectiveZ('bubble',index,b.zIndex)));
    if(clip.kind==='bubble'){const src=clip.data as Bubble;const dx=at?at.x-(src.x+src.width/2):24;const dy=at?at.y-(src.y+src.height/2):24;const copy:Bubble={...src,id:uid(),x:src.x+dx,y:src.y+dy,tailX:src.tailX+dx,tailY:src.tailY+dy,extraTails:(src.extraTails??[]).map(t=>({x:t.x+dx,y:t.y+dy})),groupId:undefined,zIndex:maxZ+1};commitElements({images,bubbles:[...bubbles,copy]});setSelected(copy.id);setSelectedPanelId(null);return;}
    const src=clip.data as ImageItem;const dx=at?at.x-(src.x+src.width/2):24;const dy=at?at.y-(src.y+src.height/2):24;const copy:ImageItem={...src,id:uid(),x:src.x+dx,y:src.y+dy,groupId:undefined,zIndex:maxZ+1};commitElements({images:[...images,copy],bubbles});setSelected(copy.id);setSelectedPanelId(null);
  };
  const createBubbleAt=(p:Point,isText:boolean)=>{
    const b=makeBubble(p,isText);
    commit({panels,images,bubbles:[...bubbles,b]});setSelected(b.id);setSelectedPanelId(null);setTool('select');setLeftTab('layers');setNotice('配置しました');
  };
  const nudgeSelected=(dx:number,dy:number)=>{
    if(!selected)return;
    const target=[...images,...bubbles].find(item=>item.id===selected);
    if(!target||target.locked)return;
    if(!nudgeSnapshotRef.current)nudgeSnapshotRef.current=snapshot();
    setImages(prev=>prev.map(i=>i.id===selected?{...i,x:i.x+dx,y:i.y+dy}:i));
    setBubbles(prev=>prev.map(b=>b.id===selected?{...b,x:b.x+dx,y:b.y+dy,tailX:b.tailX+dx,tailY:b.tailY+dy,extraTails:(b.extraTails??[]).map(t=>({x:t.x+dx,y:t.y+dy}))}:b));
  };
  const finishNudge=()=>{
    if(!nudgeSnapshotRef.current)return;
    const entry=nudgeSnapshotRef.current;nudgeSnapshotRef.current=null;
    setHistory(h=>[...h.slice(-49),entry]);setFuture([]);setHasUserEdited(true);
  };
  const groupWith=(aId:string,bId:string)=>{const groupId=[...images,...bubbles].find(i=>i.id===bId)?.groupId??uid();const apply=<T extends {id:string;groupId?:string}>(items:T[]):T[]=>items.map(i=>i.id===aId||i.id===bId?{...i,groupId}:i);commitElements({images:apply(images),bubbles:apply(bubbles)});setNotice('グループ化しました');};
  const ungroup=(id:string)=>{const groupId=[...images,...bubbles].find(i=>i.id===id)?.groupId;if(!groupId)return;const clearAll=[...images,...bubbles].filter(i=>i.groupId===groupId).length<=2;const apply=<T extends {id:string;groupId?:string}>(items:T[]):T[]=>items.map(i=>i.id===id||(clearAll&&i.groupId===groupId)?{...i,groupId:undefined}:i);commitElements({images:apply(images),bubbles:apply(bubbles)});setNotice('グループを解除しました');};
  const bubbleTextShift=(b:Bubble)=>{if(!b.clipToPanel||!b.panelId)return {x:0,y:0};const panel=panels.find(item=>item.id===b.panelId);if(!panel)return {x:0,y:0};const bd=displayBoundsOf(panel);const box=bubbleTextBox(b);const m=12;const dx=Math.max(bd.left+m-box.x,Math.min(bd.right-m-(box.x+box.width),0));const dy=Math.max(bd.top+m-box.y,Math.min(bd.bottom-m-(box.y+box.height),0));return {x:dx,y:dy};};
  const layerLabel=(entry:{id:string;kind:string})=>{if(entry.kind==='borders')return 'コマ枠';if(entry.kind==='image'){const index=images.findIndex(i=>i.id===entry.id);const panel=panels.find(p=>p.id===images[index]?.panelId);return '画像'+(index+1)+(panel?'（'+panelLabel(panel)+'）':'');}const index=bubbles.findIndex(b=>b.id===entry.id);const text=bubbles[index]?.text.replace(/\s+/g,'').slice(0,8);return text?'「'+text+'」':'吹き出し'+(index+1);};
  const updateImage=(key:keyof ImageItem,value:number)=>{if(!image||image.locked)return;const next=images.map(i=>{if(i.id!==image.id)return i;if(key==='width'&&i.keepAspectRatio!==false)return {...i,width:value,height:value/(i.width/i.height)};if(key==='height'&&i.keepAspectRatio!==false)return {...i,height:value,width:value*(i.width/i.height)};return {...i,[key]:value};});commitElements({images:next,bubbles});};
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
  const mergeWithNeighbor=(edgeId:string)=>{
    const order=readingOrderPanels(panels);
    const edge=topology.edges.find(e=>e.id===edgeId);
    if(!edge)return;
    const faceIds=edge.halfEdgeIds.map(id=>topology.halfEdges.find(h=>h.id===id)?.faceId);
    const panelIds=faceIds.map(fid=>topology.faces.find(f=>f.id===fid)?.panelId).filter((id):id is string=>Boolean(id));
    const keptId=order.find(p=>panelIds.includes(p.id))?.id;
    const result=mergeTopologyEdge(topology,edgeId,keptId);
    if(!result){setNotice('この境界では結合できませんでした');return;}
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
    commitTopology(result.topology,nextImages);
    setSelectedPanelId(result.keptPanelId);
    setNotice('コマを結合しました（元に戻すで戻せます）');
  };
  const panelLabel=(panel:Panel)=>{const index=panelReadingOrder.findIndex(p=>p.id===panel.id);const b=panelBounds(panel.points);const cx=b.left+b.width/2,cy=b.top+b.height/2;const col=cx<pageSize.width/3?'左':cx>pageSize.width*2/3?'右':'中央';const row=cy<pageSize.height/3?'上':cy>pageSize.height*2/3?'下':'中';return `コマ${index+1}（${row}${col==='中央'?'':col}）`;};
  let presetPreviewId=0;
  const presetTargetPanels=pendingPreset?readingOrderPanels(presetPanels(pendingPreset,pageSize,()=>`preset-preview-${presetPreviewId++}`)):[];
  const presetImages=images.filter(item=>item.panelId!==null);
  return <div className="app-shell" onPointerDown={e=>{if(exportMenuOpen&&!(e.target as HTMLElement).closest('.export-menu-wrap'))setExportMenuOpen(false);}}>
    <header className="topbar"><div className="brand"><div className="brand-mark">M</div><div><strong>Manga Page Editor</strong></div></div><div className="top-actions">
      <button onClick={undo} disabled={!history.length} title="元に戻す"><Undo2 size={16}/></button><button onClick={redo} disabled={!future.length} title="やり直す"><Redo2 size={16}/></button><button onClick={()=>projectRef.current?.click()}><FolderOpen size={16}/> 開く</button><button onClick={save}><ArrowDownToLine size={16}/> 保存</button><button aria-pressed={preview} onClick={()=>setPreview(v=>!v)}>{preview?'編集に戻る':'プレビュー'}</button><span className="export-menu-wrap"><button className="primary" aria-expanded={exportMenuOpen} onClick={()=>setExportMenuOpen(v=>!v)}><FileImage size={16}/> PNG出力</button>{exportMenuOpen&&<div className="export-menu" role="menu"><span className="export-menu-label">出力サイズ</span>{[1,2,3].map(scale=><button key={scale} role="menuitemradio" aria-checked={exportScale===scale} className={exportScale===scale?'export-size chosen':'export-size'} onClick={()=>setExportScale(scale)}><span>{scale}x</span><small>{pageSize.width*scale}×{pageSize.height*scale}px</small></button>)}<button className="primary export-run" onClick={()=>{setExportMenuOpen(false);exportPng();}}>このページを出力</button>{pages.length>1&&<button className="export-run" disabled={exportingAll} onClick={()=>{setExportMenuOpen(false);exportAllPng();}}>全ページを出力（ZIP）</button>}</div>}</span>
    </div></header>
    {contextMenu&&<div className="context-menu" role="menu" style={{left:contextMenu.x,top:contextMenu.y}}>
      {contextMenu.targetId?<>
        <button onClick={()=>{duplicateElement(contextMenu.targetId!);setContextMenu(null);}}>複製 (Ctrl+D)</button>
        <button onClick={()=>{copyElement(contextMenu.targetId!);setContextMenu(null);}}>コピー (Ctrl+C)</button>
        <button onClick={()=>{moveLayer(contextMenu.targetId!,'up');setContextMenu(null);}}>前面へ (])</button>
        <button onClick={()=>{moveLayer(contextMenu.targetId!,'down');setContextMenu(null);}}>背面へ ([)</button>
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
      {recoveryRecord&&(recoveryCorrupted?<div className="recovery-banner" role="alert"><span>自動保存データが破損しているため復元できません。</span><button onClick={discardRecovery}>破棄して新規作成</button></div>:<div className="recovery-banner" role="alert"><span>前回の自動保存データがあります。作業を続けますか？</span><button className="primary" onClick={restoreRecovery}>復元する</button><button onClick={discardRecovery}>破棄して新規作成</button></div>)}
    <div className="workspace">
      <aside className="left-rail">
          <button className={leftTab==='layers'?'left-tab active':'left-tab'} aria-label="タブ レイヤー" title="レイヤー" onClick={()=>setLeftTab(leftTab==='layers'?null:'layers')}><Layers size={18}/><span>レイヤー</span></button>
          <button className={leftTab==='presets'?'left-tab active':'left-tab'} aria-label="タブ コマ割り" title="コマ割り (P)" onClick={()=>setLeftTab(leftTab==='presets'?null:'presets')}><LayoutGrid size={18}/><span>コマ割り</span></button>
          <button className={leftTab==='pages'?'left-tab active':'left-tab'} aria-label="タブ ページ" title="ページ" onClick={()=>setLeftTab(leftTab==='pages'?null:'pages')}><Files size={18}/><span>ページ</span></button>
          <button className={leftTab==='text'?'left-tab active':'left-tab'} aria-label="タブ テキスト" title="テキスト" onClick={()=>setLeftTab('text')}><MessageCircle size={18}/><span>テキスト</span></button>
          <div className="rail-spacer"/>
        </aside>
        {leftTab&&<aside key={leftTab} className="left-panel">
          <div className="left-panel-head"><span>{leftTab==='presets'?'コマ割り':leftTab==='pages'?'ページ':leftTab==='layers'?'レイヤー':leftTab==='text'?'テキスト':''}</span><button className="mini-button" aria-label="パネルを閉じる" onClick={()=>setLeftTab(null)}>×</button></div>
          <div className="left-panel-body">
          {leftTab==='text'&&<div className="panel-settings">
        <section className="property-section bubble-catalog-section"><div className="bubble-catalog">
          <button aria-label="テキストのみ" title="テキストのみ" className={tool==='text'?'bubble-choice selected':'bubble-choice'} onClick={()=>{setTool('text');setNotice('クリックした位置にテキストを作成します');}}><svg className="bubble-preview" viewBox="0 0 100 82"><text x="50" y="52" textAnchor="middle" fontSize="30" fontWeight="700" fontFamily="'Kiwi Maru',sans-serif" fill="#f2f4f8">文字</text></svg><span className="bubble-catalog-label">文字のみ</span></button>
          {BUBBLE_CATALOG.map(item=>{
            const {bubble:preview,viewBox}=catalogPreview(item);
            return <button key={item.name} aria-label={item.name} title={item.name} className={(tool==='bubble'&&pendingBubble.name===item.name?'bubble-choice selected':'bubble-choice')} onClick={()=>{setPendingBubble(item);setTool('bubble');setNotice(`クリックした位置に「${item.name}」を作成します`);}}><svg className="bubble-preview" viewBox={viewBox}>{item.preset?.doubleFrame&&<path d={bubbleDoubleFramePath(preview,5)} fill="none" stroke="#dfe5ee" strokeWidth="1.9" strokeLinejoin="round"/>}<path d={bubbleOutlinePath(preview)} fill="#fff" stroke="#17191d" strokeWidth="2.2" strokeLinejoin="round"/>{item.preset?.thoughtTail&&thoughtTailCircles(preview).map((circle,index)=><circle key={index} cx={circle.x} cy={circle.y} r={circle.r} fill="#fff" stroke="#17191d" strokeWidth="2"/>)}<text x={preview.width/2} y={preview.height/2+5.5} textAnchor="middle" fontSize="15" fontWeight="700" fontFamily="'Kiwi Maru',sans-serif" fill="#17191d">文字</text></svg><span className="bubble-catalog-label">{item.name}</span></button>;
          })}
        </div></section>
        <section className="property-section"><label>配置</label><label className="check-row"><input type="checkbox" checked={bubbleInside} onChange={e=>setBubbleInside(e.target.checked)}/> コマ内に収める</label></section><p className="hint">Bキーで前回と同じ種類を続けて置けます</p>
        </div>}
        {leftTab==='presets'&&<div className="panel-settings">
        <section className="property-section"><button className={tool==='split'?'action-button toggle-on':'action-button'} aria-label="コマ分割" aria-pressed={tool==='split'} title="コマ分割 (C)" onClick={()=>setTool(tool==='split'?'select':'split')}><Scissors size={15}/> コマ分割</button><p className="hint">コマの上をドラッグすると、その線で分割します</p></section>
        <section className="property-section"><label>コマ間</label><div className="setting-row">
          <div className={gutter===0?'dimmed':undefined}><SplitButton label="コマ間の色" circle description="コマとコマの間の帯と、ページ余白の色です。コマの中には塗られません。「透明」にするとPNG出力でも透明になります。" value={background} noneValue="transparent" noneLabel="透明" open={openSplit==='mat'} onToggle={()=>setOpenSplit(openSplit==='mat'?null:'mat')} onChange={value=>{updateBackground(value);setOpenSplit(null);}}/></div>
          <div className="size-field"><NumberField ariaLabel="コマ間の幅" min={0} max={100} step={1} value={gutter} onCommit={v=>changeGutter(v)}/><span className="unit">px</span></div>
        </div></section>
        <section className="property-section"><label>枠線</label><div className="setting-row">
          <div><SplitButton label="枠線の色（全コマ共通）" circle description="全コマ共通の枠線の色です。透明を選ぶと枠線なしになります。1つのコマだけ変えたい場合は、そのコマを選択してください。" value={panelBorder.visible?panelBorder.color:'transparent'} noneValue="transparent" noneLabel="透明（枠線なし）" open={openSplit==='frame'} onToggle={()=>setOpenSplit(openSplit==='frame'?null:'frame')} onChange={value=>{if(value==='transparent')updatePageBorder({visible:false});else updatePageBorder({color:value,visible:true});setOpenSplit(null);}}/></div>
          <div className="size-field"><NumberField ariaLabel="コマ枠線の太さ" min={0} max={50} step={1} value={panelBorder.visible?panelBorder.width:0} onCommit={v=>updatePageBorder({width:v===0?panelBorder.width:v,visible:v>0})}/><span className="unit">px</span></div>
          {gutter===0&&<div className="field-row"><label>外枠サイズ</label><NumberField ariaLabel="外枠の太さ" min={0} max={50} step={1} value={panelBorder.outerWidth} onCommit={v=>updatePageBorder({outerWidth:v})}/><span className="unit">px</span></div>}
        </div></section>
        <section className="property-section"><label>コマ背景色</label><div className="pane-color-rows">
          <SplitButton label="コマ内の背景色（全コマ共通）" circle description="各コマの内側、画像の後ろに敷く色です。「なし」だと透明になります。1つのコマだけ変えたい場合は、そのコマを選択してください。" value={panelBorder.fill} noneValue="none" noneLabel="なし（透明）" open={openSplit==='fill'} onToggle={()=>setOpenSplit(openSplit==='fill'?null:'fill')} onChange={value=>{updatePageBorder({fill:value});setOpenSplit(null);}}/>
        </div></section>
        <section className="property-section"><label>プリセット</label><div className="preset-drawer">{pendingPreset?<div className="preset-confirm"><span>「{pendingPreset.name}」を適用すると現在のコマ割りが変わります。吹き出しは位置を保ちます。{presetImages.length>0?'画像ごとの移動先を確認・変更してから適用してください。':'コマに紐づいた画像はないため、画像割当ての確認は不要です。'}</span>{presetImages.length>0&&<div className="preset-image-mappings"><div className="preset-map-overview"><svg viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} role="img" aria-label="新しいコマの番号と配置" className="preset-map-svg">{presetTargetPanels.map((panel,index)=>{const center=panel.points.reduce((sum,point)=>({x:sum.x+point.x/panel.points.length,y:sum.y+point.y/panel.points.length}),{x:0,y:0});return <g key={panel.id}><polygon points={panel.points.map(point=>`${point.x},${point.y}`).join(' ')} fill="#dfe6ee" stroke="#3a414c" strokeWidth={Math.max(pageSize.width,pageSize.height)/180}/><text x={center.x} y={center.y} textAnchor="middle" dominantBaseline="middle" fill="#222831" fontSize={Math.max(pageSize.width,pageSize.height)/32} fontWeight="700">{index+1}</text></g>;})}</svg><small>番号は割当て先の識別用です</small></div><div className="preset-image-map-list"><strong>画像ごとの移動先</strong><p>最初の候補は従来の対応順です。必要に応じて画像ごとに変更できます。</p>{presetImages.map(item=>{const sourcePanel=panels.find(panel=>panel.id===item.panelId);const targetIndex=presetImageAssignments[item.id]??null;const source=assets.find(asset=>asset.id===item.assetId)?.src??item.src;return <div className="preset-image-row" key={item.id}>{source?<img className="preset-image-thumb" src={source} alt=""/>:<span className="preset-image-thumb empty"/>}<span className="preset-image-name"><strong>{item.name}</strong><small>{sourcePanel?panelLabel(sourcePanel):'元コマ不明'}</small></span><select aria-label={`${item.name}の移動先`} value={targetIndex===null?'none':String(targetIndex)} onChange={event=>setPresetImageAssignments(previous=>({...previous,[item.id]:event.target.value==='none'?null:Number(event.target.value)}))}><option value="none">コマ外（マスクなし）</option>{presetTargetPanels.map((_panel,index)=><option key={index} value={index}>{`新しいコマ ${index+1}`}</option>)}</select></div>;})}</div></div>}<div className="preset-confirm-actions"><button className="primary" onClick={()=>applyPreset(pendingPreset)}>適用する</button><button onClick={()=>{setPendingPreset(null);setPresetImageAssignments({});}}>キャンセル</button></div></div>:<>{[...new Set(PANEL_PRESETS.map(preset=>preset.category))].map(category=>(<div className="preset-category" key={category}><span className="preset-category-name">{category}</span><div className="preset-grid">{PANEL_PRESETS.filter(preset=>preset.category===category).map(preset=>(<button key={preset.id} className="preset-item" onClick={()=>requestPreset(preset)} aria-label={`プリセット ${preset.name}`}><svg viewBox="0 0 75 100" className="preset-thumb" aria-hidden="true">{preset.panels.map((panel,i)=><polygon key={i} points={panel.points.map(([x,y])=>`${x*75},${y*100}`).join(' ')} fill="#dfe6ee" stroke="#3a414c" strokeWidth={2}/>)}</svg><span>{preset.name}</span></button>))}</div></div>))}</>}</div><label className="check-row"><input type="checkbox" checked={frameHalo} onChange={e=>setFrameHalo(e.target.checked)}/> 白い枠線の下地を表示</label><p className="hint">現在のコマ割り全体を置き換えます</p></section></div>}{leftTab==='pages'&&<div className="pages-tab"><div className="pages-tab-head"><span className="crumb">ページ {String(currentPageIndex+1).padStart(2,'0')} / {pages.length}</span><span className="canvas-meta">{pageSize.width} × {pageSize.height} px</span></div><details className="page-dims"><summary>ページ寸法 {pageSize.width} × {pageSize.height} px</summary>
          <div className="field-row"><label>サイズ</label><select aria-label="ページサイズ" value={pageSize.width+'x'+pageSize.height} onChange={e=>{const [width,height]=e.target.value.split('x').map(Number);resizePage({width,height});}}>{PAGE_PRESETS.map(preset=><option key={preset.label} value={preset.width+'x'+preset.height}>{preset.label}</option>)}{!PAGE_PRESETS.some(preset=>preset.width===pageSize.width&&preset.height===pageSize.height)&&<option value={pageSize.width+'x'+pageSize.height}>カスタム</option>}</select></div>
          <div className="field-grid">
            <div className="field-row"><label>幅</label><NumberField min={PAGE_SIZE_MIN} max={PAGE_SIZE_MAX} value={customSize.width} onCommit={value=>setCustomSize(v=>({...v,width:value}))}/></div>
            <div className="field-row"><label>高さ</label><NumberField min={PAGE_SIZE_MIN} max={PAGE_SIZE_MAX} value={customSize.height} onCommit={value=>setCustomSize(v=>({...v,height:value}))}/></div>
          </div>
          <div className="button-grid"><button className="action-button" onClick={applyCustomSize}>寸法を適用</button><button className="action-button" onClick={()=>resizePage({width:pageSize.height,height:pageSize.width})}>縦横入替</button></div>
          <p className="hint">現在 {pageSize.width} × {pageSize.height} px（ページ {currentPageIndex+1} / {pages.length}）</p>
        </details><div className="page-list">{pages.map((pg,i)=>(<button key={pg.id} className={pg.id===currentPageId?'page-thumb active':'page-thumb'} onClick={()=>switchPage(pg.id)} aria-label={`ページ${i+1}へ移動`}><svg viewBox={`0 0 ${pg.page.width} ${pg.page.height}`} className="page-thumb-svg" aria-hidden="true"><rect width={pg.page.width} height={pg.page.height} fill={pg.page.background==='transparent'?'#ffffff':pg.page.background}/>{pg.panels.map(panel=><path key={panel.id} d={pointsToPath(pg.topology&&(pg.page.panelBorder?.gutter??0)>0?panelDisplayPolygon(pg.topology,panel.id,pg.page.panelBorder!.gutter):panel.points)} fill="#dfe6ee" stroke="#3a414c" strokeWidth={Math.max(pg.page.width,pg.page.height)/100}/>)}{pg.images.filter(image=>!image.hidden).map(image=><rect key={image.id} x={image.x} y={image.y} width={image.width} height={image.height} fill="#7fb2e5" opacity={.75}/>)}{pg.bubbles.filter(bubble=>!bubble.hidden).map(bubble=><ellipse key={bubble.id} cx={bubble.x+bubble.width/2} cy={bubble.y+bubble.height/2} rx={bubble.width/2} ry={bubble.height/2} fill="#ffffff" stroke="#3a414c"/>)}</svg><span>{i+1}</span></button>))}</div><div className="page-strip-actions"><button onClick={addPage}>ページ追加</button><button onClick={duplicateCurrentPage}>複製</button><button onClick={deleteCurrentPage} disabled={pages.length<=1} className={confirmDeletePageId===currentPageId?'danger-arm':undefined}>{confirmDeletePageId===currentPageId?'本当に削除？':'削除'}</button><button onClick={()=>moveCurrentPage(-1)} disabled={currentPageIndex===0} aria-label="ページを前へ">←</button><button onClick={()=>moveCurrentPage(1)} disabled={currentPageIndex===pages.length-1} aria-label="ページを後へ">→</button></div>
</div>}
          {leftTab==='layers'&&<><section className="property-section layers-section">{groupingId&&<p className="hint">グループにする相手のレイヤー名を押してください</p>}<div className="layer-list">{(()=>{
          const frontToBack=[...layers].reverse();
          const renderRow=(entry:(typeof layers)[number])=>{
            if(entry.kind==='borders')return <div className="layer-row" key="borders"><span className="layer-name">コマ枠</span><button className="layer-btn" onClick={()=>setPanelBorder({...panelBorder,visible:!panelBorder.visible})}>{panelBorder.visible?'非表示':'表示'}</button></div>;
            const item=[...images,...bubbles].find(i=>i.id===entry.id)!;
            return <div className={`layer-row ${selected===entry.id?'selected':''} ${groupingId&&groupingId!==entry.id?'group-target':''}`} key={entry.id} onClick={e=>{if((e.target as HTMLElement).closest('.layer-btn'))return;if(groupingId&&groupingId!==entry.id){groupWith(groupingId,entry.id);setGroupingId(null);}else setSelected(entry.id);}}><span className="layer-type">{entry.kind==='bubble'?<MessageCircle size={13}/>:<ImageIcon size={13}/>}</span><span className="layer-name">{layerLabel(entry)}{item.groupId?'（グループ）':''}</span><div className="layer-btns"><button className="layer-btn" aria-label="前面へ" onClick={()=>moveLayer(entry.id,'up')}>↑</button><button className="layer-btn" aria-label="背面へ" onClick={()=>moveLayer(entry.id,'down')}>↓</button><button className="layer-btn" onClick={()=>setLayerFlag(entry.id,{hidden:!item.hidden})} aria-label={item.hidden?'表示':'非表示'}>{item.hidden?<EyeOff size={13}/>:<Eye size={13}/>}</button><button className="layer-btn" onClick={()=>setLayerFlag(entry.id,{locked:!item.locked})} aria-label={item.locked?'解除':'ロック'}>{item.locked?<Lock size={13}/>:<Unlock size={13}/>}</button>{item.groupId?<button className="layer-btn" onClick={()=>ungroup(entry.id)}>グループ解除</button>:<button className="layer-btn" onClick={()=>setGroupingId(groupingId===entry.id?null:entry.id)}>{groupingId===entry.id?'中止':'グループ化'}</button>}</div></div>;
          };
          const panelGroups=panelReadingOrder.map(panel=>({panel,entries:frontToBack.filter(entry=>(entry.kind==='image'&&images.find(i=>i.id===entry.id)?.panelId===panel.id)||(entry.kind==='bubble'&&bubbles.find(b=>b.id===entry.id)?.panelId===panel.id))}));
          const looseEntries=frontToBack.filter(entry=>(entry.kind==='bubble'&&!bubbles.find(b=>b.id===entry.id)?.panelId)||(entry.kind==='image'&&!images.find(i=>i.id===entry.id)?.panelId));
          return <>
            {frontToBack.filter(entry=>entry.kind==='borders').map(renderRow)}
            {panelGroups.map(({panel,entries})=><div key={panel.id} className="layer-group"><div className={`layer-group-head ${selectedPanelId===panel.id?'selected':activePanelId===panel.id?'active-parent':''}`} onClick={()=>{setSelectedPanelId(panel.id);setSelected(null);}}><button className="layer-btn" aria-label="折りたたみ" onClick={e=>{e.stopPropagation();setCollapsedPanels(prev=>{const next=new Set(prev);if(next.has(panel.id))next.delete(panel.id);else next.add(panel.id);return next;});}}>{collapsedPanels.has(panel.id)?'▸':'▾'}</button><span className="layer-name">{panelLabel(panel)}</span><button className="layer-btn layer-add" aria-label={`${panelLabel(panel)}に画像を追加`} onClick={e=>{e.stopPropagation();setSelectedPanelId(panel.id);setSelected(null);pendingPanelIdRef.current=panel.id;imageRef.current?.click();}}>+</button></div>{!collapsedPanels.has(panel.id)&&entries.map(renderRow)}</div>)}
            {looseEntries.length>0&&<div className="layer-group"><div className="layer-group-head"><span className="layer-name">コマ外</span></div>{looseEntries.map(renderRow)}</div>}
          </>;
        })()}</div></section><section className="property-section assets-section"><label>素材</label>{assets.length===0?<p className="hint">ドラッグ＆ドロップでも追加できます</p>:<div className="asset-grid">{assets.map(asset=><button key={asset.id} className="asset-item" onClick={()=>placeAsset(asset)} aria-label={`素材 ${asset.name} を配置`}><img src={asset.src} alt=""/><span>{asset.name}</span></button>)}</div>}</section></>}
          </div>
        </aside>}
      <main className="canvas-area">
        {tool==='image'&&<div className="mode-banner" role="status">画像を入れるコマをクリックしてください（Escでキャンセル）</div>}
        <div className="canvas-scroll" ref={canvasScrollRef} onDragOver={e=>e.preventDefault()} onDrop={onDropImages} onPointerDown={e=>{if(e.target===e.currentTarget){setSelected(null);setSelectedPanelId(null);}}}><div key={currentPage.id} className="page-wrap" style={{width:pageSize.width*zoom,height:pageSize.height*zoom}}><svg ref={svgRef} className={preview?'page-svg preview':'page-svg'} viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} style={{width:pageSize.width*zoom,height:pageSize.height*zoom,cursor:tool==='select'?'default':tool==='text'?'text':tool==='image'?'copy':tool==='bubble'?BUBBLE_CURSOR:'crosshair'}} onPointerDown={onDown} onContextMenu={e=>{e.preventDefault();const p=point(e as unknown as PointerEvent<SVGSVGElement>);const hitBubble=[...bubbles].sort((a,b)=>(b.zIndex??0)-(a.zIndex??0)).find(b=>!b.hidden&&p.x>=b.x&&p.x<=b.x+b.width&&p.y>=b.y&&p.y<=b.y+b.height);const hitImage=hitBubble?undefined:[...images].sort((a,b)=>(b.zIndex??0)-(a.zIndex??0)).find(i=>!i.hidden&&pointInPlacement(i,i.rotation,p));const hitPanel=panels.find(panel=>pointInPanel(panel,p));const targetId=hitBubble?.id??hitImage?.id??null;if(targetId){setSelected(targetId);setSelectedPanelId(null);}else if(hitPanel){setSelectedPanelId(hitPanel.id);setSelected(null);}setContextMenu({x:Math.min(e.clientX,window.innerWidth-230),y:Math.min(e.clientY,window.innerHeight-320),pageX:p.x,pageY:p.y,targetId,panelId:hitPanel?.id??null});}} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={()=>{setPanningId(null);if(boundaryDragRef.current){setPanels(boundaryDragRef.current.beforePanels.panels);setTopology(boundaryDragRef.current.beforePanels.topology!);boundaryDragRef.current=null;}if(tailDragRef.current){setBubbles(tailDragRef.current.before.bubbles);tailDragRef.current=null;}if(dragRef.current){setImages(dragRef.current.before.images);setBubbles(dragRef.current.before.bubbles);dragRef.current=null;}if(scaleDragRef.current){setImages(scaleDragRef.current.before.images);scaleDragRef.current=null;}setSplitStart(null);setSplitEnd(null);}}>
          <defs>{panels.map(p=><clipPath id={`clip-${p.id}`} key={p.id}><path d={pointsToPath(displayPolygonOf(p))}/></clipPath>)}{bubbles.map(b=><clipPath id={`text-clip-${b.id}`} key={`text-clip-${b.id}`}><path d={bubbleOutlinePath(b)}/></clipPath>)}<clipPath id="page-clip"><rect width={pageSize.width} height={pageSize.height}/></clipPath><mask id="mat-mask"><rect width={pageSize.width} height={pageSize.height} fill="#ffffff"/>{panels.map(p=><path key={p.id} d={pointsToPath(displayPolygonOf(p))} fill="#000000"/>)}</mask><pattern id="transparent-checker" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" fill="#fff"/><rect width="12" height="12" fill="#d5d5d5"/><rect x="12" y="12" width="12" height="12" fill="#d5d5d5"/></pattern></defs><rect className="editor-only" width={pageSize.width} height={pageSize.height} fill="url(#transparent-checker)" pointerEvents="none"/>{background!=='transparent'&&<rect className="page-mat" width={pageSize.width} height={pageSize.height} fill={background} mask="url(#mat-mask)" pointerEvents="none"/>}
          {panels.map(panel=>{const fill=panelFill(panel);return fill!=='none'?<path key={'fill-'+panel.id} className="panel-fill" d={pointsToPath(displayPolygonOf(panel))} fill={fill} pointerEvents="none"/>:null;})}
          {!preview&&panels.map((panel,index)=>{const b=displayBoundsOf(panel);return <text key={'num-'+panel.id} className="editor-only panel-number" x={b.left+b.width/2} y={b.top+b.height/2} textAnchor="middle" dominantBaseline="central" fontSize={Math.min(b.width,b.height)*0.45} pointerEvents="none">{index+1}</text>;})}
          {layers.map(entry=>{
            if(entry.kind==='borders')return <g key="borders" className="borders-layer">{panelBorder.visible&&(gutter>0
            ? panels.map(panel=>panelFrameVisible(panel)?<g key={panel.id}>{frameHalo&&isLightColor(panelFrameColor(panel))&&<path className="editor-only panel-frame-halo" d={pointsToPath(displayPolygonOf(panel))} fill="none" stroke={BORDER_HALO} strokeWidth={panelFrameWidth(panel)+3} strokeLinejoin="miter" pointerEvents="none"/>}<path className="panel-frame" d={pointsToPath(displayPolygonOf(panel))} fill="none" stroke={panelFrameColor(panel)} strokeWidth={panelFrameWidth(panel)} strokeLinejoin="miter" pointerEvents="none"/></g>:null)
            : <>{topology.edges.filter(edge=>edge.kind!=='page-border').map(edge=>{const a=topology.vertices.find(v=>v.id===edge.startVertexId),b=topology.vertices.find(v=>v.id===edge.endVertexId);if(!a||!b)return null;return <g key={edge.id}>{frameHalo&&isLightColor(panelBorder.color)&&<line className="editor-only panel-frame-halo" x1={a.x} y1={a.y} x2={b.x} y2={b.y} fill="none" stroke={BORDER_HALO} strokeWidth={panelBorder.width+3} strokeLinejoin="miter" pointerEvents="none"/>}<line className="panel-edge" x1={a.x} y1={a.y} x2={b.x} y2={b.y} fill="none" stroke={panelBorder.color} strokeWidth={panelBorder.width} strokeLinejoin="miter" pointerEvents="none"/></g>;})}
          {frameHalo&&isLightColor(panelBorder.color)&&<rect className="editor-only panel-frame-halo" x={panelBorder.outerWidth/2} y={panelBorder.outerWidth/2} width={pageSize.width-panelBorder.outerWidth} height={pageSize.height-panelBorder.outerWidth} fill="none" stroke={BORDER_HALO} strokeWidth={panelBorder.outerWidth+3} pointerEvents="none"/>}<rect x={panelBorder.outerWidth/2} y={panelBorder.outerWidth/2} width={pageSize.width-panelBorder.outerWidth} height={pageSize.height-panelBorder.outerWidth} fill="none" stroke={panelBorder.color} strokeWidth={panelBorder.outerWidth} pointerEvents="none"/>
          {panels.filter(panel=>panel.borderColor!==undefined||panel.borderWidth!==undefined||panel.borderVisible!==undefined).map(panel=>panelFrameVisible(panel)?<g key={panel.id}>{frameHalo&&isLightColor(panelFrameColor(panel))&&<path className="editor-only panel-frame-halo" d={pointsToPath(panel.points)} fill="none" stroke={BORDER_HALO} strokeWidth={panelFrameWidth(panel)+3} strokeLinejoin="miter" pointerEvents="none"/>}<path className="panel-frame" d={pointsToPath(panel.points)} fill="none" stroke={panelFrameColor(panel)} strokeWidth={panelFrameWidth(panel)} strokeLinejoin="miter" pointerEvents="none"/></g>:null)}</>)}
          {selectedPanel&&!selected&&<path className="editor-only" d={pointsToPath(displayPolygonOf(selectedPanel))} fill="rgba(63,167,255,0.05)" stroke="#3fa7ff" strokeWidth={3/zoom} pointerEvents="none"/>}
          </g>;
            if(entry.kind==='image'){const im=images.find(i=>i.id===entry.id);if(!im||im.hidden)return null;const src=assets.find(asset=>asset.id===im.assetId)?.src??im.src??'';return <g key={im.id} clipPath={im.panelId?`url(#clip-${im.panelId})`:undefined} opacity={im.opacity} onPointerDown={e=>beginDrag(e,im.id,im.x,im.y)} className={selected===im.id?'selected-object':''}><image href={src} x={im.x} y={im.y} width={im.width} height={im.height} preserveAspectRatio="xMidYMid meet" transform={imageTransform(im)}/></g>;}
            const b=bubbles.find(item=>item.id===entry.id);if(!b||b.hidden)return null;return <g key={b.id} onPointerDown={e=>beginDrag(e,b.id,b.x,b.y)} onDoubleClick={e=>{e.stopPropagation();setSelected(b.id);setEditingBubbleId(b.id);}}>{b.doubleFrame&&<path d={bubbleDoubleFramePath(b)} fill="none" stroke={b.strokeColor??'#17191d'} strokeWidth={Math.max(1.5,(b.strokeWidth??3)*0.7)} strokeLinejoin="round" pointerEvents="none"/>}<path clipPath={b.clipToPanel&&b.panelId?`url(#clip-${b.panelId})`:undefined} d={bubbleOutlinePath(b)} fill={b.fill??'#fff'} stroke={b.strokeColor??'#17191d'} strokeWidth={b.strokeWidth??3} strokeLinejoin="round"/>{b.thoughtTail&&thoughtTailCircles(b).map((circle,index)=><circle key={index} cx={circle.x} cy={circle.y} r={circle.r} fill={b.fill??'#fff'} stroke={b.strokeColor??'#17191d'} strokeWidth={b.strokeWidth??3}/>)}<g clipPath={b.clipToPanel?undefined:`url(#text-clip-${b.id})`} transform={`translate(${bubbleTextShift(b).x+(b.textOffsetX??0)} ${bubbleTextShift(b).y+(b.textOffsetY??0)})`}>{layoutBubbleText({text:b.text,...bubbleTextBox(b),fontSize:b.fontSize,vertical:b.vertical,lineSpacing:b.lineSpacing,letterSpacing:b.letterSpacing}).flatMap((glyph,index)=>{const glyphProps={x:glyph.x,y:glyph.y,textAnchor:'middle' as const,dominantBaseline:'middle' as const,fontSize:b.fontSize*(glyph.scale??1),fontFamily:glyphFontFamily(b.fontFamily,glyph.text),fontWeight:b.bold?700:500,paintOrder:'stroke' as const,strokeLinejoin:'round' as const,style:glyph.vertical?{writingMode:'vertical-rl' as const,textOrientation:'upright' as const,fontFeatureSettings:'"vert" 1, "vrt2" 1'}:undefined};const outer=(b.textStroke2Width??0)>0?<text key={'outer-'+index} {...glyphProps} fill={b.textStroke2Color??'#111111'} stroke={b.textStroke2Color??'#111111'} strokeWidth={(b.textStrokeWidth??0)+b.textStroke2Width!*2}>{glyph.text}</text>:null;const inner=<text key={index} {...glyphProps} fill={b.textColor??'#111111'} stroke={(b.textStrokeWidth??0)>0?(b.textStrokeColor??'#ffffff'):undefined} strokeWidth={(b.textStrokeWidth??0)>0?b.textStrokeWidth:undefined}>{glyph.text}</text>;return outer?[outer,inner]:[inner];})}</g>{selected===b.id&&<><path className="selection-box" d={bubbleOutlinePath(b)} fill="none" strokeWidth="2"/>{!b.locked&&!b.tailHidden&&[{x:b.tailX,y:b.tailY},...(b.extraTails??[])].map((tail,tailIndex)=>{const tip=tailTip(b,tail,tailIndex===0);return <g key={tailIndex}><circle className="editor-only" cx={tip.x} cy={tip.y} r="22" fill="transparent" onPointerDown={e=>beginTailDrag(e,b,tailIndex-1)}/><circle className="editor-only tail-handle" cx={tip.x} cy={tip.y} r="8" pointerEvents="none"/></g>;})}</>}</g>;
          })}
          {image&&!image.hidden&&<g className="editor-only">{panningId===image.id&&image.panelId&&<image href={assets.find(asset=>asset.id===image.assetId)?.src??image.src??''} x={image.x} y={image.y} width={image.width} height={image.height} preserveAspectRatio="xMidYMid meet" opacity={0.35} pointerEvents="none" transform={imageTransform(image)}/>}<rect className="selection-box" x={image.x} y={image.y} width={image.width} height={image.height} fill="none" transform={`rotate(${image.rotation} ${image.x+image.width/2} ${image.y+image.height/2})`}/>{!image.locked&&handlePositions(image,image.rotation).map(handle=><circle key={handle.id} className={`image-handle image-handle-${handle.id}`} cx={handle.x} cy={handle.y} r={7/zoom} onPointerDown={e=>beginScale(e,image,handle.id)}/>)}</g>}
          {editingBubbleId&&(()=>{const b=bubbles.find(item=>item.id===editingBubbleId);if(!b)return null;return <foreignObject x={b.x} y={b.y} width={b.width} height={b.height}><textarea className="bubble-inline-edit" autoFocus value={b.text} onPointerDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onBlur={()=>setEditingBubbleId(null)} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape')setEditingBubbleId(null);}} onChange={e=>{const text=e.target.value;setBubbles(prev=>prev.map(item=>item.id===b.id?{...item,text}:item));}}/></foreignObject>;})()}
          {splitStart&&splitEnd&&<line className="editor-only" x1={splitStart.x} y1={splitStart.y} x2={splitEnd.x} y2={splitEnd.y} stroke={snapSplitLine(splitStart,splitEnd).snapped?'#3fa7ff':'#d84e55'} strokeWidth="3" strokeDasharray="9 6"/>}
        </svg></div></div><div className="zoom-float"><button aria-label="縮小" title="縮小" onClick={()=>setZoom(z=>Math.max(.28,z-.08))}><ZoomOut size={16}/></button><span aria-label="ズーム倍率">{Math.round(zoom*100)}%</span><button aria-label="拡大" title="拡大" onClick={()=>setZoom(z=>Math.min(1.2,z+.08))}><ZoomIn size={16}/></button><button aria-label="全体表示" title="全体表示" onClick={()=>fitZoom(pageSize)}>全体</button></div><footer className="statusbar"><span className="status-dot"/>{notice}<span className="status-right" aria-label="ズーム倍率">{Math.round(zoom*100)}%　|　Ctrl/Cmd + Z：元に戻す　|　Delete：削除</span></footer>
      </main>
      {(bubble||image||selectedPanel)&&<aside key={bubble?'bubble':image?'image':'panel'} className="inspector property-pane"><div className="inspector-head"><strong>{bubble?'吹き出し':image?'画像':panelLabel(selectedPanel!)}</strong><button className="mini-button" aria-label="プロパティを閉じる" onClick={()=>{setSelected(null);setSelectedPanelId(null);}}><X size={14}/></button></div>
        {bubble?<><section className="property-section"><label>文字</label><textarea value={bubble.text} onChange={e=>{const text=e.target.value;const needed=requiredBubbleExtent({text,fontSize:bubble.fontSize,vertical:bubble.vertical,lineSpacing:bubble.lineSpacing,letterSpacing:bubble.letterSpacing,width:bubble.width,height:bubble.height,kind:bubble.kind});const overflows=bubble.vertical?needed>bubble.width:needed>bubble.height;if(!overflows){updateBubble({text});return;}const fitted=fitBubbleToText({text,fontSize:bubble.fontSize,vertical:bubble.vertical,lineSpacing:bubble.lineSpacing,letterSpacing:bubble.letterSpacing,currentWidth:bubble.width,currentHeight:bubble.height,kind:bubble.kind});let width=Math.min(pageSize.width,Math.max(bubble.width,fitted.width));let height=Math.min(pageSize.height,Math.max(bubble.height,fitted.height));if(width<fitted.width)height=Math.min(pageSize.height,Math.max(height,requiredBubbleExtent({text,fontSize:bubble.fontSize,vertical:bubble.vertical,lineSpacing:bubble.lineSpacing,letterSpacing:bubble.letterSpacing,width,height:bubble.height,kind:bubble.kind})));if(height<fitted.height&&bubble.vertical)width=Math.min(pageSize.width,Math.max(width,requiredBubbleExtent({text,fontSize:bubble.fontSize,vertical:bubble.vertical,lineSpacing:bubble.lineSpacing,letterSpacing:bubble.letterSpacing,width:bubble.width,height,kind:bubble.kind})));const clamp=(value:number,max:number)=>Math.max(0,Math.min(value,Math.max(0,max)));updateBubble({text,width,height,x:clamp(bubble.x+(bubble.width-width)/2,pageSize.width-width),y:clamp(bubble.y+(bubble.height-height)/2,pageSize.height-height)});}}/><div className="field-row"><label>文字サイズ</label><NumberField min={8} max={96} value={bubble.fontSize} onCommit={value=>updateBubble({fontSize:value})}/></div><div className="field-row"><label>フォント</label><select aria-label="フォント" value={bubble.fontFamily??'Noto Sans JP'} onChange={e=>updateBubble({fontFamily:e.target.value})}>{(['文字用','描き文字用'] as const).map(group=><optgroup key={group} label={group}>{FONT_OPTIONS.filter(option=>option.group===group).map(option=><option key={option.value} value={option.value} style={{fontFamily:option.family}}>{option.label}</option>)}</optgroup>)}</select></div><div className="field-grid"><div className="field-row"><label>行間</label><NumberField min={0.8} max={2.4} step={0.05} value={bubble.lineSpacing??1.4} onCommit={value=>updateBubble({lineSpacing:value})}/></div><div className="field-row"><label>字間</label><NumberField min={-2} max={12} step={1} value={bubble.letterSpacing??0} onCommit={value=>updateBubble({letterSpacing:value})}/></div></div><div className="toggle-grid"><label className="check-row"><input type="checkbox" checked={bubble.vertical} onChange={e=>{const vertical=e.target.checked;const swap=(vertical&&bubble.width>bubble.height)||(!vertical&&bubble.height>bubble.width);updateBubble(swap?{vertical,width:bubble.height,height:bubble.width,x:bubble.x+(bubble.width-bubble.height)/2,y:bubble.y+(bubble.height-bubble.width)/2}:{vertical});}}/> 縦書き</label><label className="check-row"><input type="checkbox" checked={bubble.bold===true} onChange={e=>updateBubble({bold:e.target.checked})}/> 太字</label></div><button className="action-button" onClick={()=>{const size=fitBubbleToText({text:bubble.text,fontSize:bubble.fontSize,vertical:bubble.vertical,lineSpacing:bubble.lineSpacing,letterSpacing:bubble.letterSpacing,currentWidth:bubble.width,currentHeight:bubble.height,kind:bubble.kind});updateBubble({width:size.width,height:size.height,x:bubble.x+(bubble.width-size.width)/2,y:bubble.y+(bubble.height-size.height)/2});setNotice('文字量に合わせて吹き出しの大きさを調整しました');}}>文字量に合わせる</button></section><section className="property-section"><label>形状</label><div className="button-grid">{([['oval','丸'],['rounded','角丸'],['rect','四角'],['hex','六角'],['tag','タグ'],['cloud','雲形'],['shout','叫び']] as const).map(([kind,label],index)=><button key={kind} className={bubble.kind===kind?'action-button bubble-choice selected':'action-button bubble-choice'} onClick={()=>updateBubble({kind})}><svg className="bubble-preview" viewBox="0 0 100 70"><path d={bubbleOutlinePath({id:'preview',x:10,y:7,width:80,height:48,tailX:34,tailY:66,text:'',fontSize:20,vertical:false,kind,wobble:0.8,wobbleSeed:index*1.37+0.6})} fill="#fff" stroke="#17191d" strokeWidth="2" strokeLinejoin="round"/></svg><span>{label}</span></button>)}</div>{bubble.kind==='cloud'&&<div className="field-row"><label>もくもくの数</label><NumberField ariaLabel="もくもくの数" min={4} max={20} step={1} value={bubble.cloudBumps??9} onCommit={v=>updateBubble({cloudBumps:v})}/></div>}{bubble.kind==='shout'&&shout&&<><div className="field-row"><label>とげ数</label><NumberField ariaLabel="とげ数" min={6} max={32} step={1} value={bubble.shoutSpikes??16} onCommit={v=>updateBubble({shoutSpikes:v})}/></div><div className="field-row"><label>外側（凸）</label><span className="style-control"><input type="range" aria-label="外側（凸）" min="0.6" max="1.5" step="0.01" value={shout.outer} onChange={e=>{const outer=Number(e.target.value);updateBubble({shoutOuter:outer,shoutInner:Math.min(shout.inner,outer-0.05),shoutDepth:undefined});}}/><span className="range-value">{Math.round(shout.outer*100)}%</span></span></div><div className="field-row"><label>内側（凹）</label><span className="style-control"><input type="range" aria-label="内側（凹）" min="0.25" max={Math.max(0.26,shout.outer-0.05)} step="0.01" value={shout.inner} onChange={e=>updateBubble({shoutOuter:shout.outer,shoutInner:Number(e.target.value),shoutDepth:undefined})}/><span className="range-value">{Math.round(shout.inner*100)}%</span></span></div><p className="hint">外側はとげの先端、内側は谷の位置です（吹き出しの大きさに対する割合）。</p></>}<div className="field-row"><label>輪郭の揺れ</label><input type="range" aria-label="輪郭の揺れ" min="0" max="1" step="0.05" value={bubble.wobble??0} onChange={e=>updateBubble({wobble:Number(e.target.value)})}/></div><div className="toggle-grid"><label className="check-row"><input type="checkbox" checked={bubble.doubleFrame===true} onChange={e=>updateBubble({doubleFrame:e.target.checked})}/> 二重線</label></div></section><section className="property-section"><label>トゲ</label><div className="toggle-grid"><label className="check-row"><input type="checkbox" checked={bubble.tailHidden===true} onChange={e=>updateBubble({tailHidden:e.target.checked})}/> トゲを隠す</label><label className="check-row"><input type="checkbox" checked={bubble.thoughtTail===true} onChange={e=>updateBubble({thoughtTail:e.target.checked})}/> 丸しっぽ</label><label className="check-row"><input type="checkbox" checked={bubble.tailFixed===true} onChange={e=>updateBubble({tailFixed:e.target.checked})}/> トゲ先端を固定</label></div><div className="field-grid"><div className="field-row"><label>トゲ幅</label><NumberField min={8} max={80} value={Math.round(bubble.tailWidth??bubbleTail!.tailWidth)} onCommit={value=>updateBubble({tailWidth:value})}/></div><div className="field-row"><label>トゲ長さ</label><NumberField min={4} max={240} value={Math.round(effectiveTailLength(bubble))} onCommit={value=>{const point=tailPointForLength(bubble,value);updateBubble({tailX:point.x,tailY:point.y,tailLength:undefined});}}/></div></div><div className="field-row"><label>トゲの曲がり</label><input type="range" min="-1" max="1" step="0.1" value={bubble.tailCurve??0} onChange={e=>updateBubble({tailCurve:Number(e.target.value)})}/></div><div className="field-row"><label>トゲの鋭さ</label><input type="range" min="0" max="1" step="0.1" value={bubble.tailSharpness??0} onChange={e=>updateBubble({tailSharpness:Number(e.target.value)})}/></div>{(bubble.extraTails??[]).map((_tail,index)=><div className="field-row" key={index}><label>{'トゲ'+(index+2)}</label><button className="action-button" onClick={()=>updateBubble({extraTails:(bubble.extraTails??[]).filter((_,i)=>i!==index)})}>削除</button></div>)}<button className="action-button" disabled={(bubble.extraTails??[]).length>=3} onClick={()=>{const cx=bubble.x+bubble.width/2,cy=bubble.y+bubble.height/2;const angle=Math.atan2(bubble.tailY-cy,bubble.tailX-cx)+Math.PI;const r=Math.max(bubble.width,bubble.height)/2+60;updateBubble({extraTails:[...(bubble.extraTails??[]),{x:cx+Math.cos(angle)*r,y:cy+Math.sin(angle)*r}]});}}>トゲを追加</button><p className="hint">青い先端ハンドルをドラッグして、トゲの向きと位置を調整できます。</p></section><section className="property-section"><label>色</label><div className="shape-options"><button onClick={()=>updateBubble({fill:'#ffffff',strokeColor:'#17191d',strokeWidth:3,textColor:'#111111'})}>通常</button><button onClick={()=>updateBubble({fill:'#111111',strokeColor:'#111111',strokeWidth:3,textColor:'#ffffff'})}>黒フキ</button><button onClick={()=>updateBubble({kind:'rect',fill:'#ffffff',strokeColor:'#17191d',strokeWidth:2,textColor:'#111111',tailHidden:true})}>ナレーション</button><button onClick={()=>updateBubble({fill:'none',strokeWidth:0,textColor:'#111111',textStrokeColor:'#ffffff',textStrokeWidth:4})}>枠なし</button></div><div className="field-row"><label>中の色</label><span className="style-control"><select aria-label="吹き出しの中の色" value={bubble.fill===undefined||bubble.fill==='#ffffff'?'#ffffff':bubble.fill==='#111111'||bubble.fill==='#000000'?'#111111':bubble.fill==='none'?'none':'custom'} onChange={e=>{if(e.target.value!=='custom')updateBubble({fill:e.target.value});}}><option value="#ffffff">白</option><option value="#111111">黒</option><option value="none">なし（透明）</option><option value="custom">カスタム</option></select><input type="color" aria-label="吹き出しの塗り色" value={bubble.fill&&bubble.fill!=='none'?bubble.fill:'#ffffff'} onChange={e=>updateBubble({fill:e.target.value})}/></span></div><div className="field-row"><label>枠線の色</label><input type="color" aria-label="吹き出しの枠線の色" value={bubble.strokeColor??'#17191d'} onChange={e=>updateBubble({strokeColor:e.target.value})}/></div><div className="field-row"><label>枠線の太さ</label><select aria-label="吹き出しの枠線の太さ" value={bubble.strokeWidth??3} onChange={e=>updateBubble({strokeWidth:Number(e.target.value)})}>{[0,2,3,5,8,12].map(w=><option key={w} value={w}>{w+'px'}</option>)}</select></div><div className="field-row"><label>文字色</label><input type="color" aria-label="文字色" value={bubble.textColor??'#111111'} onChange={e=>updateBubble({textColor:e.target.value})}/></div></section><details className="property-section"><summary>詳細</summary><span className="property-sublabel">文字のフチ</span><div className="field-row"><label>文字のフチ</label><span className="style-control"><input type="range" aria-label="文字のフチの太さ" min="0" max="12" step="0.5" value={bubble.textStrokeWidth??0} onChange={e=>updateBubble({textStrokeWidth:Number(e.target.value)})}/><input type="color" aria-label="文字のフチ色" value={bubble.textStrokeColor??'#ffffff'} onChange={e=>updateBubble({textStrokeColor:e.target.value})}/></span></div><div className="field-row"><label>二重フチ（外側）</label><span className="style-control"><input type="range" aria-label="二重フチの太さ" min="0" max="10" step="0.5" value={bubble.textStroke2Width??0} onChange={e=>updateBubble({textStroke2Width:Number(e.target.value)})}/><input type="color" aria-label="二重フチの色" value={bubble.textStroke2Color??'#111111'} onChange={e=>updateBubble({textStroke2Color:e.target.value})}/></span></div><p className="hint">文字のフチは太さ0でなし。二重フチは外側にもう1色重ねます（白フチ＋黒フチなど）。</p><span className="property-sublabel">文字の位置</span><div className="field-grid"><div className="field-row"><label>文字X</label><NumberField min={-400} max={400} step={1} value={bubble.textOffsetX??0} onCommit={v=>updateBubble({textOffsetX:v})}/></div><div className="field-row"><label>文字Y</label><NumberField min={-400} max={400} step={1} value={bubble.textOffsetY??0} onCommit={v=>updateBubble({textOffsetY:v})}/></div></div><div className="toggle-grid"><label className="check-row"><input type="checkbox" checked={bubble.clipToPanel===true} disabled={!bubble.panelId} onChange={e=>updateBubble({clipToPanel:e.target.checked})}/> コマで切る</label></div><span className="property-sublabel">位置・サイズ</span><div className="field-grid">{(['x','y','width','height'] as const).map(key=><div className="field-row" key={key}><label>{{x:'X位置',y:'Y位置',width:'幅',height:'高さ'}[key]}</label><NumberField min={key==='width'||key==='height'?24:undefined} value={Math.round(bubble[key])} onCommit={value=>updateBubble({[key]:value})}/></div>)}</div></details></>:image?<section className="property-section"><label>位置・サイズ</label><div className="file-name">{image.name}</div><div className="field-grid">{(['x','y','width','height','rotation'] as const).map(k=><div className="field-row" key={k}><label>{{x:'X位置',y:'Y位置',width:'幅',height:'高さ',rotation:'回転'}[k]}</label><NumberField min={k==='width'||k==='height'?1:undefined} value={Math.round(image[k])} onCommit={value=>updateImage(k,value)}/></div>)}</div><label className="check-row"><input type="checkbox" checked={image.keepAspectRatio!==false} onChange={e=>updateImageAspect(e.target.checked)}/> 縦横比を固定</label><div className="field-row"><label>不透明度</label><input type="range" min="0" max="1" step="0.05" value={image.opacity} onChange={e=>updateImage('opacity',Number(e.target.value))}/></div></section>:null}
        {selectedPanel&&!bubble&&!image&&<><section className="property-section"><label>コマ</label><button className="delete-button" onClick={()=>{pendingPanelIdRef.current=selectedPanel.id;imageRef.current?.click();}}><ImagePlus size={15}/> このコマに画像を追加</button>{panelNeighbors(topology,selectedPanel.id).map(neighbor=>{const target=panels.find(p=>p.id===neighbor.panelId);return target?<button key={neighbor.edgeId} className="action-button" onClick={()=>mergeWithNeighbor(neighbor.edgeId)}>{panelLabel(target)}と結合</button>:null;})}</section><section className="property-section"><label>色・枠線</label><div className="field-row"><label>背景色</label><span className="style-control"><select aria-label="このコマ内の背景色" value={selectedPanel.fill===undefined?'default':(selectedPanel.fill==='none'||selectedPanel.fill==='#ffffff'||selectedPanel.fill==='#000000'||selectedPanel.fill==='#808080'?selectedPanel.fill:'custom')} onChange={e=>{const value=e.target.value;if(value==='custom')return;updatePanelStyle(selectedPanel.id,{fill:value==='default'?undefined:value});}}><option value="default">ページ共通の設定に従う</option><option value="none">なし（透明）</option><option value="#ffffff">白</option><option value="#000000">黒</option><option value="#808080">グレー</option><option value="custom">カスタム</option></select><input type="color" aria-label="このコマ内の背景色（カスタム）" value={panelFill(selectedPanel)==='none'?'#ffffff':panelFill(selectedPanel)} onChange={e=>updatePanelStyle(selectedPanel.id,{fill:e.target.value})}/></span></div><div className="field-row"><label>枠線の色</label><span className="style-control"><input type="color" aria-label="このコマの枠線の色" value={panelFrameColor(selectedPanel)} onChange={e=>updatePanelStyle(selectedPanel.id,{borderColor:e.target.value})}/><button className="mini-button" onClick={()=>updatePanelStyle(selectedPanel.id,{borderColor:undefined})}>既定</button></span></div><div className="field-row"><label>枠線の太さ</label><span className="style-control"><NumberField ariaLabel="このコマの枠線の太さ" min={0} max={50} step={1} value={selectedPanel.borderWidth??panelBorder.width} onCommit={v=>updatePanelStyle(selectedPanel.id,{borderWidth:v})}/><span className="unit">px</span><button className="mini-button" onClick={()=>updatePanelStyle(selectedPanel.id,{borderWidth:undefined})}>既定</button></span></div><div className="field-row"><label>枠線</label><select aria-label="このコマの枠線表示" value={selectedPanel.borderVisible===undefined?'default':selectedPanel.borderVisible?'show':'hide'} onChange={e=>updatePanelStyle(selectedPanel.id,{borderVisible:e.target.value==='default'?undefined:e.target.value==='show'})}><option value="default">ページ共通の設定に従う</option><option value="show">表示</option><option value="hide">なし</option></select></div><button className="action-button" onClick={()=>updatePanelStyle(selectedPanel.id,{fill:undefined,borderColor:undefined,borderWidth:undefined,borderVisible:undefined})}>見た目をページ既定に戻す</button></section><details className="property-section"><summary>コマのレイヤー</summary><div className="panel-layer-list">{[...layers].reverse().filter(entry=>entry.kind==='image'&&images.find(i=>i.id===entry.id)?.panelId===selectedPanel.id).map(entry=>{const im=images.find(i=>i.id===entry.id)!;return <div key={entry.id} className="layer-row" onClick={()=>{setSelected(entry.id);setSelectedPanelId(null);}}><span className="layer-name">{im.backgroundFixed?'背景：':''}{im.name||'画像'}{im.locked?'（ロック中）':''}</span><div className="layer-btns"><button className="layer-btn" onClick={e=>{e.stopPropagation();setLayerFlag(entry.id,{hidden:!im.hidden});}}>{im.hidden?'表示':'非表示'}</button><button className="layer-btn" onClick={e=>{e.stopPropagation();setLayerFlag(entry.id,{locked:!im.locked});}}>{im.locked?'解除':'ロック'}</button></div></div>;})}{!images.some(i=>i.panelId===selectedPanel.id)&&<p className="hint">このコマにはまだ画像がありません。画像を追加すると、背景と前素材を重ねられます。</p>}</div><p className="hint">画像はコマの形状でマスクされます。結合すると境界が消えて1つのコマになり、画像は読み順で先のコマへ移ります。</p></details></>}
        {image&&<><section className="property-section"><label>配置</label><div className="button-grid"><button className="action-button" onClick={()=>fitImage('cover')} disabled={!image.panelId}>コマに合わせる</button><button className="action-button" onClick={()=>fitImage('contain')} disabled={!image.panelId}>コマ内に収める</button></div>{image.panelId&&!image.backgroundFixed&&<><span className="property-sublabel">コマ内配置</span><div className="button-grid button-grid-3"><button className="action-button" onClick={()=>alignPanelImage('left')}>左に配置</button><button className="action-button" onClick={()=>alignPanelImage('center')}>中央に配置</button><button className="action-button" onClick={()=>alignPanelImage('right')}>右に配置</button></div></>}<span className="property-sublabel">所属コマ</span><select value={image.panelId??''} onChange={e=>updateImagePanel(e.target.value)}><option value="">コマ外（マスクなし）</option>{panelReadingOrder.map(p=><option key={p.id} value={p.id}>{panelLabel(p)}</option>)}</select>{!image.panelId&&<><span className="property-sublabel">コマ外配置</span><div className="button-grid button-grid-3"><button className="action-button" onClick={()=>alignSelectedSprite('left')}>左に配置</button><button className="action-button" onClick={()=>alignSelectedSprite('center')}>中央に配置</button><button className="action-button" onClick={()=>alignSelectedSprite('right')}>右に配置</button></div></>}</section><details className="property-section"><summary>画像の操作</summary><div className="button-grid"><button className="action-button" onClick={()=>{replaceModeRef.current='frame';replaceRef.current?.click();}}>画像を差し替え</button><button className="action-button" onClick={()=>{replaceModeRef.current='keepRect';replaceRef.current?.click();}}>位置・サイズ保持で差し替え</button><button className="action-button" onClick={toggleImageFlip}>左右反転{image.flipX?'（反転中）':''}</button><button className="action-button" onClick={duplicateImagePlacement}><ImagePlus size={15}/> 別コマにも配置</button>{image.panelId&&<button className="action-button" onClick={toggleBackgroundFixed}>{image.backgroundFixed?'背景固定を解除':'コマ背景として固定'}</button>}</div><p className="hint">コマを選ぶと、元画像を変更せずに表示範囲だけをクリッピングします。コマ外の画像はドラッグ時に下辺と左・中央・右へ吸着します。画像に覆われたコマはAlt+クリックで選択できます。</p></details></>}
        {(bubble||image)&&<div className="property-bottom"><button className="delete-button" onClick={remove}><Trash2 size={15}/> 選択要素を削除</button></div>}
      </aside>}
    </div>
    <input ref={projectRef} type="file" accept="application/json,.json" hidden onChange={e=>{const f=e.target.files?.[0];if(f)load(f);e.currentTarget.value='';}}/><input ref={imageRef} type="file" accept="image/*" hidden onChange={e=>{const f=e.target.files?.[0];if(f)addImage(f);e.currentTarget.value='';}}/><input ref={replaceRef} type="file" accept="image/*" hidden onChange={e=>{const f=e.target.files?.[0];if(f)void replaceSelectedImage(f);e.currentTarget.value='';}}/>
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
