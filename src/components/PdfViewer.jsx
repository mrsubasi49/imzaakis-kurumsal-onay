import { Download, ExternalLink, FileText, Lock } from 'lucide-react';

export default function PdfViewer({ pdfUrl, downloadUrl, filename, isLocked, docCode }) {
  return (
    <div className="card pdf-sticky-card" style={{ overflow: 'hidden' }}>
      <div className="pdf-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
          <FileText size={17} color="var(--ink-800)" style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                fontWeight: 600,
                fontSize: 13.5,
                color: 'var(--ink-900)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title={filename || `${docCode}.pdf`}
            >
              {filename || `${docCode}.pdf`}
            </div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--ink-500)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              Orijinal içerik + Resmi Onay ve İmza Tablosu
            </div>
          </div>
          {isLocked && (
            <span className="badge badge-success" style={{ flexShrink: 0 }}>
              <Lock size={11} /> Kilitli
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {pdfUrl && (
            <a href={pdfUrl} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
              <ExternalLink size={13} /> Tam Ekran
            </a>
          )}
          {(downloadUrl || pdfUrl) && (
            <a href={downloadUrl || pdfUrl} download className="btn btn-primary btn-sm">
              <Download size={13} /> İndir
            </a>
          )}
        </div>
      </div>

      {pdfUrl ? (
        <iframe title={`PDF Önizleme - ${docCode}`} src={`${pdfUrl}#view=FitH`} className="pdf-viewer-frame" />
      ) : (
        <div className="empty-state" style={{ height: 480, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          PDF önizlemesi yükleniyor...
        </div>
      )}
    </div>
  );
}
