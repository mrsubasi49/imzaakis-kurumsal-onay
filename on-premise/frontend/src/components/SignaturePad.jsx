import { useEffect, useRef, useState } from 'react';
import { Eraser, Image as ImageIcon, PenTool, Type, CheckCircle2 } from 'lucide-react';
import { buildSavedSignatureUrl } from '../api';

const SIGNATURE_FONTS = [
  { id: 'caveat', label: 'El Yazısı', family: "'Caveat', cursive", size: 52 },
  { id: 'marck', label: 'Kaligrafi', family: "'Marck Script', cursive", size: 48 },
  { id: 'cormorant', label: 'Klasik İtalik', family: "'Cormorant Garamond', serif", style: 'italic', size: 46 },
];

const INK_COLORS = [
  { id: 'navy', label: 'Lacivert Mürekkep', hex: '#0f2654' },
  { id: 'black', label: 'Siyah Mürekkep', hex: '#0f172a' },
];

export default function SignaturePad({
  defaultName = '',
  hasSavedSignature = false,
  allowSaved = true,
  onChange,
}) {
  const [mode, setMode] = useState(hasSavedSignature && allowSaved ? 'SAVED' : 'DRAW');
  const [inkColor, setInkColor] = useState(INK_COLORS[0].hex);
  const [typedText, setTypedText] = useState(defaultName);
  const [selectedFont, setSelectedFont] = useState(SIGNATURE_FONTS[0]);
  const [uploadedPreview, setUploadedPreview] = useState(null);
  const [hasDrawn, setHasDrawn] = useState(false);

  const canvasRef = useRef(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef(null);

  // Sync typed signature PNG whenever text, font, or color changes in TYPE mode
  useEffect(() => {
    if (mode !== 'TYPE') return;
    const trimmed = (typedText || '').trim();
    if (!trimmed) {
      onChange?.({ ready: false, dataUrl: null, method: 'TYPE', useSaved: false });
      return;
    }
    const off = document.createElement('canvas');
    off.width = 560;
    off.height = 170;
    const ctx = off.getContext('2d');
    ctx.clearRect(0, 0, off.width, off.height);
    ctx.fillStyle = inkColor;
    const fontStyle = selectedFont.style ? `${selectedFont.style} ` : '';
    ctx.font = `${fontStyle}600 ${selectedFont.size}px ${selectedFont.family}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(trimmed, off.width / 2, off.height / 2 - 4);

    // Subtle corporate underline flourish
    ctx.strokeStyle = inkColor;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(90, 128);
    ctx.quadraticCurveTo(280, 118, 470, 125);
    ctx.stroke();

    onChange?.({
      ready: true,
      dataUrl: off.toDataURL('image/png'),
      method: 'TYPE',
      useSaved: false,
    });
  }, [mode, typedText, selectedFont, inkColor]);

  // Notify parent when switching modes
  useEffect(() => {
    if (mode === 'SAVED') {
      onChange?.({
        ready: Boolean(hasSavedSignature),
        dataUrl: null,
        method: 'SAVED',
        useSaved: true,
      });
    } else if (mode === 'UPLOAD') {
      onChange?.({
        ready: Boolean(uploadedPreview),
        dataUrl: uploadedPreview,
        method: 'UPLOAD',
        useSaved: false,
      });
    } else if (mode === 'DRAW') {
      if (!hasDrawn) {
        onChange?.({ ready: false, dataUrl: null, method: 'DRAW', useSaved: false });
      }
    }
  }, [mode, hasSavedSignature, uploadedPreview, hasDrawn]);

  // Setup crisp canvas resolution when DRAW tab mounts
  useEffect(() => {
    if (mode !== 'DRAW') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0) {
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }
  }, [mode]);

  const getCoords = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    try {
      canvas.setPointerCapture?.(e.pointerId);
    } catch {}
    isDrawingRef.current = true;
    const pt = getCoords(e);
    lastPointRef.current = pt;

    const ctx = canvas.getContext('2d');
    ctx.strokeStyle = inkColor;
    ctx.fillStyle = inkColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 1.4, 0, Math.PI * 2);
    ctx.fill();

    setHasDrawn(true);
    onChange?.({
      ready: true,
      dataUrl: canvas.toDataURL('image/png'),
      method: 'DRAW',
      useSaved: false,
    });
  };

  const handlePointerMove = (e) => {
    if (!isDrawingRef.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const pt = getCoords(e);
    const prev = lastPointRef.current;

    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPointRef.current = pt;
    if (!hasDrawn) setHasDrawn(true);
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    setHasDrawn(true);
    const canvas = canvasRef.current;
    if (canvas) {
      onChange?.({
        ready: true,
        dataUrl: canvas.toDataURL('image/png'),
        method: 'DRAW',
        useSaved: false,
      });
    }
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasDrawn(false);
    onChange?.({ ready: false, dataUrl: null, method: 'DRAW', useSaved: false });
  };

  const handleImageUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      setUploadedPreview(result);
      onChange?.({ ready: true, dataUrl: result, method: 'UPLOAD', useSaved: false });
    };
    reader.readAsDataURL(file);
  };

  return (
    <div>
      <div className="sig-mode-tabs">
        <button
          id="sig-mode-draw"
          type="button"
          className={`sig-mode-btn ${mode === 'DRAW' ? 'active' : ''}`}
          onClick={() => setMode('DRAW')}
        >
          <PenTool size={14} /> Çizim
        </button>
        <button
          id="sig-mode-type"
          type="button"
          className={`sig-mode-btn ${mode === 'TYPE' ? 'active' : ''}`}
          onClick={() => setMode('TYPE')}
        >
          <Type size={14} /> Yazı Tipi
        </button>
        <button
          id="sig-mode-image"
          type="button"
          className={`sig-mode-btn ${mode === 'UPLOAD' || mode === 'SAVED' ? 'active' : ''}`}
          onClick={() => setMode(hasSavedSignature && allowSaved ? 'SAVED' : 'UPLOAD')}
        >
          <ImageIcon size={14} /> {hasSavedSignature && allowSaved ? 'Kayıtlı' : 'Görsel'}
        </button>
      </div>

      {mode === 'DRAW' && (
        <div>
          <div className="sig-canvas-wrap">
            <span className="sig-hint">İmzanızı bu alana çizin (fare veya dokunmatik)</span>
            <canvas
              ref={canvasRef}
              id="signature-canvas"
              className="sig-canvas"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
            />
            <div className="sig-baseline" />
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginTop: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {INK_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setInkColor(c.hex)}
                  title={c.label}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    background: c.hex,
                    border: inkColor === c.hex ? '2px solid #2563eb' : '2px solid #cbd5e1',
                    cursor: 'pointer',
                  }}
                />
              ))}
              <span className="form-hint">Mürekkep rengi</span>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearCanvas}>
              <Eraser size={13} /> Temizle
            </button>
          </div>
        </div>
      )}

      {mode === 'TYPE' && (
        <div>
          <input
            id="sig-typed-input"
            type="text"
            className="form-input"
            value={typedText}
            onChange={(e) => setTypedText(e.target.value)}
            placeholder="Adınız Soyadınız"
          />
          <div className="sig-font-grid">
            {SIGNATURE_FONTS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`sig-font-card ${selectedFont.id === f.id ? 'active' : ''}`}
                onClick={() => setSelectedFont(f)}
              >
                <span
                  style={{
                    fontFamily: f.family,
                    fontStyle: f.style || 'normal',
                    fontSize: 22,
                    color: inkColor,
                    lineHeight: 1.1,
                  }}
                >
                  {typedText.trim() || 'İmza Önizleme'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {(mode === 'SAVED' || mode === 'UPLOAD') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {allowSaved && hasSavedSignature && (
            <div
              style={{
                border: mode === 'SAVED' ? '1.5px solid var(--accent-primary)' : '1px solid var(--border-light)',
                borderRadius: 8,
                padding: 12,
                background: mode === 'SAVED' ? 'var(--accent-soft)' : 'var(--bg-subtle)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={14} color="var(--status-success)" /> Profilinizde Kayıtlı İmza
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setMode(mode === 'SAVED' ? 'UPLOAD' : 'SAVED')}
                >
                  {mode === 'SAVED' ? 'Farklı Görsel Yükle' : 'Kayıtlı İmzamı Kullan'}
                </button>
              </div>
              {mode === 'SAVED' && (
                <div
                  style={{
                    background: '#ffffff',
                    borderRadius: 6,
                    padding: 10,
                    textAlign: 'center',
                    border: '1px solid var(--border-light)',
                  }}
                >
                  <img
                    src={buildSavedSignatureUrl(Date.now())}
                    alt="Kayıtlı İmzanız"
                    style={{ maxHeight: 74, maxWidth: '100%', objectFit: 'contain' }}
                  />
                </div>
              )}
            </div>
          )}

          {mode === 'UPLOAD' && (
            <div>
              <input
                id="sig-file-upload"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="form-input"
                onChange={handleImageUpload}
              />
              <p className="form-hint" style={{ marginTop: 6 }}>
                Şeffaf arka planlı PNG veya beyaz zeminli JPG imza görseli yükleyebilirsiniz.
              </p>
              {uploadedPreview && (
                <div
                  style={{
                    marginTop: 8,
                    background: '#ffffff',
                    borderRadius: 8,
                    border: '1px solid var(--border-light)',
                    padding: 12,
                    textAlign: 'center',
                  }}
                >
                  <img
                    src={uploadedPreview}
                    alt="Yüklenen İmza Önizlemesi"
                    style={{ maxHeight: 80, maxWidth: '100%', objectFit: 'contain' }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
