'use client';

import { useEffect, useRef } from 'react';
import { ExternalLink, FileText, X } from 'lucide-react';

export type PreviewTarget = {
  documentId: string;
  name: string;
  page: number;
};

export function PdfPreview({
  target,
  onClose,
}: {
  target: PreviewTarget | null;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (target && !dialog.open) dialog.showModal();
    if (!target && dialog.open) dialog.close();
  }, [target]);

  const url = target ? `/api/document/${target.documentId}#page=${target.page}` : '';

  return (
    <dialog
      ref={dialogRef}
      className="card pdf-dialog"
      aria-labelledby="pdf-preview-title"
      onCancel={onClose}
      onClose={onClose}
    >
      {target && (
        <>
          <div className="pdf-dialog-header">
            <div className="section-title">
              <FileText size={17} />
              <h2 id="pdf-preview-title" title={target.name}>
                {target.name} <span className="page-pill">Page {target.page}</span>
              </h2>
            </div>
            <div className="pdf-dialog-actions">
              <a className="source-link" href={url} target="_blank" rel="noreferrer">
                New tab <ExternalLink size={14} />
              </a>
              <button type="button" className="icon-button" aria-label="Close PDF preview" onClick={onClose}>
                <X size={18} />
              </button>
            </div>
          </div>
          <iframe className="pdf-frame" src={url} title={`${target.name} page ${target.page}`} />
        </>
      )}
    </dialog>
  );
}
