import {
  AlertCircle,
  Camera,
  FileText,
  Globe,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { UploadedDocument } from '../types';

interface UploadCardProps {
  onDocumentUploaded: (doc: UploadedDocument) => void;
  compact?: boolean;
}

type InputSourceMode = 'file' | 'camera' | 'url';

const MAX_SIZE_BYTES = 20 * 1024 * 1024;
const ACCEPTED_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-powerpoint',
];

function LensIllustration() {
  return (
    <svg
      viewBox="0 0 120 88"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="w-28 h-20 mx-auto text-[var(--accent-teal)]"
      aria-hidden="true"
    >
      <rect
        x="16"
        y="12"
        width="54"
        height="64"
        rx="6"
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="1.75"
      />
      <path
        d="M26 28H56M26 38H52M26 48H44M26 58H48"
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <circle
        cx="72"
        cy="44"
        r="24"
        fill="var(--bg-surface)"
        stroke="currentColor"
        strokeWidth="2.25"
      />
      <path
        d="M60 39H84M60 46H80M60 53H74"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M89.5 61.5L103 75"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function UploadCard({ onDocumentUploaded, compact = false }: UploadCardProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const uploadTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const uploadPanelRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [sourceMode, setSourceMode] = useState<InputSourceMode>('file');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedName, setSelectedName] = useState<string | null>(null);

  // Camera state
  const [cameraActive, setCameraActive] = useState(false);
  const [capturedPages, setCapturedPages] = useState<string[]>([]);
  const [cameraTitle, setCameraTitle] = useState('Scanned Lecture Pages');

  // Educational URL import state
  const [urlInput, setUrlInput] = useState('');

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const validateAndUpload = async (file: File) => {
    setError(null);

    if (file.size > MAX_SIZE_BYTES) {
      setError('This file is larger than 20 MB. Please upload a file up to 20 MB.');
      return;
    }

    const lowerName = file.name.toLowerCase();
    const validExt =
      lowerName.endsWith('.pdf') ||
      lowerName.endsWith('.pptx') ||
      lowerName.endsWith('.ppt') ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.jpg') ||
      lowerName.endsWith('.jpeg');

    if (!ACCEPTED_TYPES.includes(file.type) && !validExt) {
      setError('Unsupported file type. Please choose a PDF, PPTX, PPT, PNG, or JPG file.');
      return;
    }

    setSelectedName(file.name);
    setUploading(true);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch('/api/documents/upload', {
        method: 'POST',
        body: formData,
      });

      const payload = (await response.json().catch(() => ({}))) as {
        document?: UploadedDocument;
        error?: { message?: string };
      };

      if (!response.ok || !payload.document) {
        throw new Error(payload.error?.message || 'Failed to upload and extract file.');
      }

      onDocumentUploaded(payload.document);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upload failed. Please try again.';
      setError(message);
    } finally {
      setUploading(false);
    }
  };

  const startCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError(
        'Camera capture is unavailable in this browser context. You can attach scanned PNG/JPG photos using File Upload instead.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch {
      setError(
        'Camera permission denied or no camera device detected. Please allow camera access or upload PNG/JPG photos.'
      );
    }
  };

  const captureCameraFrame = () => {
    const video = videoRef.current;
    if (!video) return;
    if (capturedPages.length >= 12) {
      setError('Maximum 12 captured pages per document.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setCapturedPages((prev) => [...prev, dataUrl]);
  };

  const submitCapturedPages = async () => {
    if (capturedPages.length === 0) return;
    setError(null);
    setUploading(true);
    try {
      const response = await fetch('/api/documents/upload-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: cameraTitle.trim() || 'Scanned Lecture Pages',
          images: capturedPages.map((data) => ({ data, mimeType: 'image/jpeg' })),
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        document?: UploadedDocument;
        error?: { message?: string };
      };
      if (!response.ok || !payload.document) {
        throw new Error(payload.error?.message || 'Camera OCR extraction failed.');
      }
      stopCameraStream();
      setCapturedPages([]);
      onDocumentUploaded(payload.document);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Camera scan upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleImportUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = urlInput.trim();
    if (!clean) return;
    setError(null);
    setUploading(true);
    try {
      const response = await fetch('/api/documents/import-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: clean }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        document?: UploadedDocument;
        error?: { message?: string };
      };
      if (!response.ok || !payload.document) {
        throw new Error(payload.error?.message || 'Could not import webpage or PDF.');
      }
      setUrlInput('');
      onDocumentUploaded(payload.document);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'URL import failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void validateAndUpload(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void validateAndUpload(file);
    }
  };

  return (
    <section aria-label="Upload course chapter">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`ll-card rounded-2xl transition-all duration-150 ${
          compact ? 'p-5 sm:p-6' : 'p-6 sm:p-8 text-center'
        } ${
          dragging
            ? 'border-2 border-dashed border-[var(--accent-teal)] bg-[var(--bg-callout)]'
            : 'border border-dashed border-[var(--border-strong)]'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          tabIndex={-1}
          aria-hidden="true"
          accept=".pdf,.pptx,.ppt,.png,.jpg,.jpeg,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint,image/png,image/jpeg"
          onChange={handleFileChange}
          className="sr-only"
        />

        {/* Source Input Mode Switch */}
        {!compact && (() => {
          const uploadModes: InputSourceMode[] = ['file', 'camera', 'url'];
          const handleUploadTabKeyDown = (
            e: React.KeyboardEvent<HTMLButtonElement>,
            idx: number
          ) => {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              const nextIdx = (idx + 1) % uploadModes.length;
              const nextMode = uploadModes[nextIdx];
              if (nextMode !== 'camera') stopCameraStream();
              setSourceMode(nextMode);
              setError(null);
              uploadTabRefs.current[nextIdx]?.focus();
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              const prevIdx = (idx - 1 + uploadModes.length) % uploadModes.length;
              const prevMode = uploadModes[prevIdx];
              if (prevMode !== 'camera') stopCameraStream();
              setSourceMode(prevMode);
              setError(null);
              uploadTabRefs.current[prevIdx]?.focus();
            } else if (e.key === 'Home') {
              e.preventDefault();
              stopCameraStream();
              setSourceMode('file');
              setError(null);
              uploadTabRefs.current[0]?.focus();
            } else if (e.key === 'End') {
              e.preventDefault();
              stopCameraStream();
              setSourceMode('url');
              setError(null);
              uploadTabRefs.current[uploadModes.length - 1]?.focus();
            } else if (e.key === 'Enter') {
              e.preventDefault();
              uploadPanelRef.current?.focus();
            }
          };

          return (
            <div
              role="tablist"
              aria-label="Choose document input method"
              className="inline-flex flex-wrap items-center gap-1 p-1 mb-6 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
            >
              <button
                ref={(el) => {
                  uploadTabRefs.current[0] = el;
                }}
                type="button"
                role="tab"
                id="upload-tab-file"
                aria-selected={sourceMode === 'file'}
                aria-controls="upload-panel"
                tabIndex={sourceMode === 'file' ? 0 : -1}
                onKeyDown={(e) => handleUploadTabKeyDown(e, 0)}
                onClick={() => {
                  stopCameraStream();
                  setSourceMode('file');
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium cursor-pointer transition-colors ${
                  sourceMode === 'file'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-teal-text)] font-semibold border border-[var(--border-subtle)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                <FileText className="w-4 h-4" aria-hidden="true" />
                <span>PDF / Slides / Image</span>
              </button>
              <button
                ref={(el) => {
                  uploadTabRefs.current[1] = el;
                }}
                type="button"
                role="tab"
                id="upload-tab-camera"
                aria-selected={sourceMode === 'camera'}
                aria-controls="upload-panel"
                tabIndex={sourceMode === 'camera' ? 0 : -1}
                onKeyDown={(e) => handleUploadTabKeyDown(e, 1)}
                onClick={() => {
                  setSourceMode('camera');
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium cursor-pointer transition-colors ${
                  sourceMode === 'camera'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-teal-text)] font-semibold border border-[var(--border-subtle)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                <Camera className="w-4 h-4" aria-hidden="true" />
                <span>Camera Scan</span>
              </button>
              <button
                ref={(el) => {
                  uploadTabRefs.current[2] = el;
                }}
                type="button"
                role="tab"
                id="upload-tab-url"
                aria-selected={sourceMode === 'url'}
                aria-controls="upload-panel"
                tabIndex={sourceMode === 'url' ? 0 : -1}
                onKeyDown={(e) => handleUploadTabKeyDown(e, 2)}
                onClick={() => {
                  stopCameraStream();
                  setSourceMode('url');
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium cursor-pointer transition-colors ${
                  sourceMode === 'url'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-teal-text)] font-semibold border border-[var(--border-subtle)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                <Globe className="w-4 h-4" aria-hidden="true" />
                <span>Educational URL</span>
              </button>
            </div>
          );
        })()}

        <div
          ref={uploadPanelRef}
          role={!compact ? 'tabpanel' : undefined}
          id={!compact ? 'upload-panel' : undefined}
          aria-labelledby={!compact ? `upload-tab-${sourceMode}` : undefined}
          tabIndex={!compact ? -1 : undefined}
          className="focus:outline-none"
        >

        {compact ? (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-start gap-4 text-left">
              <div className="w-11 h-11 rounded-xl bg-[var(--bg-callout)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0">
                {uploading ? (
                  <Loader2 className="w-5 h-5 text-[var(--accent-teal)] animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="w-5 h-5 text-[var(--accent-teal)]" aria-hidden="true" />
                )}
              </div>
              <div>
                <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
                  {uploading ? 'Extracting pages and checking readability...' : 'Upload another chapter or lecture slides'}
                </h2>
                <p className="text-sm text-[var(--text-secondary)] mt-0.5">
                  {uploading && selectedName
                    ? `Reading "${selectedName}" page by page.`
                    : 'Drop a PDF, PPTX, PPT, PNG, or JPG up to 20 MB.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              className="ll-btn-primary shrink-0"
            >
              <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{uploading ? 'Extracting…' : 'Choose file'}</span>
            </button>
          </div>
        ) : sourceMode === 'file' ? (
          <div className="max-w-lg mx-auto space-y-5">
            {uploading ? (
              <div className="space-y-3 py-2 max-w-sm mx-auto" aria-busy="true">
                <div className="ll-skeleton h-5 w-48 mx-auto" />
                <div className="ll-skeleton h-3 w-full" />
                <div className="ll-skeleton h-3 w-5/6 mx-auto" />
              </div>
            ) : (
              <LensIllustration />
            )}

            <div className="space-y-2">
              <h2 className="text-xl sm:text-2xl font-semibold text-[var(--text-primary)]">
                {uploading
                  ? 'Reading your chapter page by page…'
                  : 'Drop your textbook PDF, slides, or page photo here'}
              </h2>
              <p className="text-[17px] text-[var(--text-secondary)] leading-[1.7]">
                {uploading && selectedName
                  ? `Extracting "${selectedName}". Scanned pages or images use OCR automatically.`
                  : 'Accepts PDF, PPTX, PPT, PNG, or JPG up to 20 MB. Exact page numbers are kept for every definition and quiz answer.'}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
              <button
                type="button"
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
                className="ll-btn-primary w-full sm:w-auto !min-h-[48px] !px-6"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{uploading ? 'Extracting pages…' : 'Choose PDF, PPTX, or image'}</span>
              </button>
            </div>
          </div>
        ) : sourceMode === 'camera' ? (
          <div className="max-w-xl mx-auto space-y-4 text-left">
            <div className="text-center space-y-1">
              <h2 className="font-display text-xl font-semibold">
                Multi-Page Camera Scan
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Capture textbook pages sequentially with your webcam or phone camera and assemble them into one searchable document.
              </p>
            </div>

            <div className="space-y-1">
              <label htmlFor="camera-doc-title" className="text-xs font-semibold">
                Document title
              </label>
              <input
                id="camera-doc-title"
                type="text"
                value={cameraTitle}
                onChange={(e) => setCameraTitle(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
              />
            </div>

            {cameraActive ? (
              <div className="space-y-3">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full max-h-64 rounded-xl bg-black object-cover border border-[var(--border-subtle)]"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={captureCameraFrame}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-[var(--accent-teal)] text-white text-sm font-semibold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Capture Page ({capturedPages.length}/12)</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopCameraStream}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm cursor-pointer"
                  >
                    Stop Camera
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent-teal)] text-white text-sm font-semibold hover:bg-[var(--accent-teal-hover)] cursor-pointer"
                >
                  <Camera className="w-4 h-4" aria-hidden="true" />
                  <span>Open Camera</span>
                </button>
              </div>
            )}

            {capturedPages.length > 0 && (
              <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
                <div className="flex flex-wrap gap-2">
                  {capturedPages.map((img, i) => (
                    <div key={i} className="relative w-20 h-24 rounded-lg overflow-hidden border border-[var(--border-strong)]">
                      <img src={img} alt={`Captured page ${i + 1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() =>
                          setCapturedPages((prev) => prev.filter((_, idx) => idx !== i))
                        }
                        aria-label={`Remove captured page ${i + 1}`}
                        className="absolute top-1 right-1 p-1 rounded bg-slate-900/75 text-white cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => void submitCapturedPages()}
                  className="w-full min-h-[44px] rounded-xl bg-[var(--accent-teal)] text-white font-semibold text-sm hover:bg-[var(--accent-teal-hover)] disabled:opacity-60 cursor-pointer"
                >
                  {uploading
                    ? 'Running OCR on captured pages...'
                    : `Create ${capturedPages.length}-Page Document`}
                </button>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleImportUrl} className="max-w-xl mx-auto space-y-4 text-left">
            <div className="text-center space-y-1">
              <h2 className="font-display text-xl font-semibold">
                Import Public Educational Link or PDF
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Paste a public lecture article or direct textbook PDF URL (for example NCERT, DIKSHA, Wikipedia, or university course notes).
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <label htmlFor="edu-url-input" className="sr-only">
                Educational URL
              </label>
              <input
                id="edu-url-input"
                type="url"
                required
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://en.wikipedia.org/wiki/Coulomb%27s_law"
                className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
              />
              <button
                type="submit"
                disabled={uploading || !urlInput.trim()}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[var(--accent-teal)] text-white text-sm font-semibold hover:bg-[var(--accent-teal-hover)] disabled:opacity-60 cursor-pointer"
              >
                {uploading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Importing...</span>
                  </>
                ) : (
                  <>
                    <Globe className="w-4 h-4" aria-hidden="true" />
                    <span>Import Link</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-6 text-left flex items-start gap-3 p-4 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger-text)] text-sm"
          >
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold">Import issue</p>
              <p className="mt-0.5">{error}</p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
