import React from 'react';
import { X, Sun, Flame, Moon, Lamp, Sparkles } from 'lucide-react';
import {
  LIGHT_PRESETS,
  PAPER_COLOR_PRESETS,
  type FontFamily,
  type LightPreset,
  type PaperColorPreset,
  type ReaderSettings,
} from '@localpaper/shared';

interface SettingsDrawerProps {
  open: boolean;
  settings: ReaderSettings;
  onChange: (next: ReaderSettings) => void;
  onClose: () => void;
}

function getPaperGradeLabel(gsm: number): string {
  if (gsm <= 65) return 'Bible / Onion-skin';
  if (gsm <= 105) return 'Trade Novel';
  if (gsm <= 150) return 'Archival Press';
  return 'Heavy Cardstock';
}

const LIGHT_ICONS: Record<LightPreset, React.ReactNode> = {
  daylight: <Sun size={15} />,
  lamp: <Lamp size={15} />,
  candlelight: <Flame size={15} />,
  fireplace: <Sparkles size={15} />,
  moonlight: <Moon size={15} />,
};

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  settings,
  onChange,
  onClose,
}) => {
  if (!open) return null;

  const update = <K extends keyof ReaderSettings>(key: K, value: ReaderSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <aside className="lp-drawer" aria-label="Paper and Lighting Settings">
      <div className="lp-drawer-header">
        <h2>Paper &amp; Atmosphere</h2>
        <button className="lp-icon-btn" onClick={onClose} aria-label="Close settings">
          <X size={18} />
        </button>
      </div>

      <div className="lp-drawer-body">
        {/* Paper Color */}
        <section className="lp-section">
          <h3>Paper Color</h3>
          <div className="lp-swatch-grid">
            {(Object.keys(PAPER_COLOR_PRESETS) as PaperColorPreset[]).map((key) => {
              const preset = PAPER_COLOR_PRESETS[key];
              const active = settings.paperColor === key;
              return (
                <button
                  key={key}
                  className={`lp-swatch-btn ${active ? 'active' : ''}`}
                  onClick={() => update('paperColor', key)}
                  title={preset.label}
                >
                  <span className="lp-swatch-dot" style={{ background: preset.hex }} />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
          <label className="lp-custom-color">
            <span>Custom Paper Tint</span>
            <input
              type="color"
              aria-label="Custom paper color"
              value={settings.customPaperHex}
              onChange={(e) =>
                onChange({
                  ...settings,
                  paperColor: 'custom',
                  customPaperHex: e.target.value,
                })
              }
            />
          </label>
        </section>

        {/* Lighting */}
        <section className="lp-section">
          <h3>Lighting</h3>
          <div className="lp-light-grid">
            {(Object.keys(LIGHT_PRESETS) as LightPreset[]).map((key) => {
              const preset = LIGHT_PRESETS[key];
              const active = settings.lightPreset === key;
              return (
                <button
                  key={key}
                  className={`lp-pill-btn ${active ? 'active' : ''}`}
                  onClick={() =>
                    onChange({
                      ...settings,
                      lightPreset: key,
                      lightWarmth: preset.warmth,
                    })
                  }
                >
                  {LIGHT_ICONS[key]}
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>

          <label className="lp-slider-row">
            <div>
              <span>Brightness</span>
              <span className="lp-val">{Math.round(settings.lightIntensity * 100)}%</span>
            </div>
            <input
              type="range"
              aria-label="Brightness"
              min={0.3}
              max={1.9}
              step={0.05}
              value={settings.lightIntensity}
              onChange={(e) => update('lightIntensity', Number(e.target.value))}
            />
          </label>

          <label className="lp-slider-row">
            <div>
              <span>Warmth</span>
              <span className="lp-val">{Math.round(settings.lightWarmth * 100)}%</span>
            </div>
            <input
              type="range"
              aria-label="Warmth"
              min={0}
              max={1}
              step={0.02}
              value={settings.lightWarmth}
              onChange={(e) => update('lightWarmth', Number(e.target.value))}
            />
          </label>

          <label className="lp-slider-row">
            <div>
              <span>Light Angle</span>
              <span className="lp-val">{Math.round(settings.lightAngle * 90)}°</span>
            </div>
            <input
              type="range"
              aria-label="Light Angle"
              min={-1}
              max={1}
              step={0.05}
              value={settings.lightAngle}
              onChange={(e) => update('lightAngle', Number(e.target.value))}
            />
          </label>
        </section>

        {/* Physical Paper */}
        <section className="lp-section">
          <h3>Paper Physicality</h3>
          <label className="lp-slider-row">
            <div>
              <span>Age &amp; Foxing</span>
              <span className="lp-val">{settings.paperAge}%</span>
            </div>
            <input
              type="range"
              aria-label="Age"
              min={0}
              max={100}
              step={1}
              value={settings.paperAge}
              onChange={(e) => update('paperAge', Number(e.target.value))}
            />
          </label>

          <label className="lp-slider-row">
            <div>
              <span>Wear &amp; Grain</span>
              <span className="lp-val">{settings.paperWear}%</span>
            </div>
            <input
              type="range"
              aria-label="Wear"
              min={0}
              max={100}
              step={1}
              value={settings.paperWear}
              onChange={(e) => update('paperWear', Number(e.target.value))}
            />
          </label>

          <label className="lp-slider-row">
            <div>
              <span>Weight ({getPaperGradeLabel(settings.paperWeight)})</span>
              <span className="lp-val">{settings.paperWeight} gsm</span>
            </div>
            <input
              type="range"
              aria-label="Paper Weight"
              min={50}
              max={200}
              step={5}
              value={settings.paperWeight}
              onChange={(e) => update('paperWeight', Number(e.target.value))}
            />
          </label>
        </section>

        {/* Typography */}
        <section className="lp-section">
          <h3>Typography</h3>
          <div className="lp-font-row">
            {(['serif', 'garamond', 'sans', 'mono'] as FontFamily[]).map((fam) => (
              <button
                key={fam}
                className={`lp-pill-btn ${settings.fontFamily === fam ? 'active' : ''}`}
                onClick={() => update('fontFamily', fam)}
              >
                {fam.charAt(0).toUpperCase() + fam.slice(1)}
              </button>
            ))}
          </div>
          <label className="lp-slider-row">
            <div>
              <span>Font Size</span>
              <span className="lp-val">{settings.fontSize}px</span>
            </div>
            <input
              type="range"
              aria-label="Font Size"
              min={12}
              max={28}
              step={1}
              value={settings.fontSize}
              onChange={(e) => update('fontSize', Number(e.target.value))}
            />
          </label>

          <label className="lp-slider-row">
            <div>
              <span>PDF Zoom &amp; Margin Trim</span>
              <span className="lp-val">{Math.round((settings.pdfScale ?? 1.0) * 100)}%</span>
            </div>
            <input
              type="range"
              aria-label="PDF Zoom & Margin Trim"
              min={0.85}
              max={1.6}
              step={0.05}
              value={settings.pdfScale ?? 1.0}
              onChange={(e) => update('pdfScale', Number(e.target.value))}
            />
          </label>
        </section>
      </div>
    </aside>
  );
};
