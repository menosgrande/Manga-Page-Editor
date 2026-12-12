import { useState } from 'react';
import { FONT_GENRES, FONT_OPTIONS, type FontGenre } from './core/fonts';

type GenreFilter = FontGenre | 'すべて';

/**
 * Font picker browsed by letterform genre: genre chips (with counts)
 * plus a name search, then the matching faces grouped under their
 * genre with a sample of the actual letterforms. It opens on the
 * current font's genre so the first view is one genre, not all 31
 * faces (each sample also pulls its bundled font file in).
 */
export function FontPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const current = FONT_OPTIONS.find((option) => option.value === value) ?? FONT_OPTIONS[0];
  const [genre, setGenre] = useState<GenreFilter>(current.genre);
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const matches = (option: (typeof FONT_OPTIONS)[number]) =>
    (genre === 'すべて' || option.genre === genre) &&
    (!needle ||
      option.label.toLowerCase().includes(needle) ||
      option.value.toLowerCase().includes(needle) ||
      option.genre.includes(needle));
  const sections = FONT_GENRES.map(({ genre: name, note }) => ({
    genre: name,
    note,
    options: FONT_OPTIONS.filter((option) => option.genre === name && matches(option)),
  })).filter((section) => section.options.length > 0);
  const countFor = (name: GenreFilter) =>
    name === 'すべて' ? FONT_OPTIONS.length : FONT_OPTIONS.filter((option) => option.genre === name).length;

  return (
    <div className="font-picker">
      <div className="font-current">
        現在：<strong style={{ fontFamily: current.family }}>{current.label}</strong>
        <span className="font-current-genre">{current.genre}</span>
      </div>
      <div className="font-genre-chips" role="group" aria-label="書体ジャンル">
        {(['すべて', ...FONT_GENRES.map(({ genre: name }) => name)] as GenreFilter[]).map((name) => (
          <button
            key={name}
            type="button"
            className={genre === name ? 'font-genre-chip selected' : 'font-genre-chip'}
            aria-label={`書体ジャンル ${name}`}
            aria-pressed={genre === name}
            onClick={() => setGenre(name)}
          >
            {name}
            <span className="font-genre-count">{countFor(name)}</span>
          </button>
        ))}
      </div>
      <input
        type="search"
        className="font-search"
        aria-label="フォント名で探す"
        placeholder="フォント名で探す"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {sections.length === 0 ? (
        <p className="font-empty">
          該当するフォントがありません
          <button
            type="button"
            className="mini-button"
            onClick={() => {
              setQuery('');
              setGenre('すべて');
            }}
          >
            クリア
          </button>
        </p>
      ) : (
        sections.map((section) => (
          <div key={section.genre} className="font-group">
            <span className="property-sublabel">
              {section.genre}
              <span className="font-genre-note">{section.note}</span>
            </span>
            <div className="font-grid">
              {section.options.map((option) => {
                const active = current.value === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={active ? 'font-choice selected' : 'font-choice'}
                    aria-label={`フォント ${option.label}`}
                    aria-pressed={active}
                    title={`${option.label}（${option.genre}）`}
                    onClick={() => onChange(option.value)}
                  >
                    <span className="font-sample" style={{ fontFamily: option.family }}>
                      あ漢
                    </span>
                    <span className="font-choice-label">{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
