import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { useOutletContext } from "react-router";
import { AlertCircle, ImagePlus, Lock, PauseCircle, UploadCloud } from "lucide-react";

import type { AdminConfig, AuthContext } from "../type";
import { ALLOWED_MIME_TYPES, MAX_FILE_SIZE_MB } from "../lib/constants";
import { pdfToPngDataUrl } from "../lib/pdf";
import Button from "./ui/Button";

export interface UploadProps {
  /** Global admin configuration. Defaults to the platform defaults when omitted. */
  adminConfig?: Pick<AdminConfig, "allowUploads" | "maxFileSizeMB">;
  /** Invoked with the Base64 data URL and original file name once upload finishes. */
  onComplete: (base64DataUrl: string, fileName: string) => void;
}

const ACCEPT_ATTR = ALLOWED_MIME_TYPES.join(",");
const PROGRESS_STEP_MS = 40;
const MAX_PROGRESS_TICK = 12;

/** Returns a human-friendly extension for validation error messages. */
function describeAllowed(): string {
  return ALLOWED_MIME_TYPES.map((type) => (type === "application/pdf" ? "PDF" : (type.split("/")[1]?.toUpperCase() ?? type))).join(", ");
}

/**
 * Drag-and-drop floor-plan uploader.
 *
 * Handles signed-out and admin-paused states, validates MIME type and file
 * size, reads the image as a Base64 data URL, animates an Indigo progress bar,
 * and hands the result to `onComplete`.
 */
export default function Upload({ adminConfig, onComplete }: UploadProps) {
  const { isSignedIn, signIn } = useOutletContext<AuthContext>();

  const allowUploads = adminConfig?.allowUploads ?? true;
  const maxFileSizeMB =
    adminConfig?.maxFileSizeMB && adminConfig.maxFileSizeMB > 0
      ? adminConfig.maxFileSizeMB
      : MAX_FILE_SIZE_MB;
  const maxFileSizeBytes = maxFileSizeMB * 1024 * 1024;

  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const intervalRef = useRef<number | null>(null);

  const isDisabled = !isSignedIn || !allowUploads || isUploading;

  const clearProgressInterval = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  // Always clean up the progress timer when the component unmounts.
  useEffect(() => clearProgressInterval, [clearProgressInterval]);

  const handleFile = useCallback(
    (file: File) => {
      setError(null);

      const normalizedType = file.type.toLowerCase();
      // Some browsers leave `file.type` empty for PDFs picked from certain OS flows.
      const isPdf = normalizedType === "application/pdf" || /\.pdf$/i.test(file.name);
      if (
        !isPdf &&
        !ALLOWED_MIME_TYPES.includes(normalizedType as (typeof ALLOWED_MIME_TYPES)[number])
      ) {
        setError(`Unsupported file type. Please upload a ${describeAllowed()} file.`);
        return;
      }

      if (file.size > maxFileSizeBytes) {
        setError(`File is too large. Maximum size is ${maxFileSizeMB} MB.`);
        return;
      }

      if (file.size === 0) {
        setError("That file appears to be empty. Choose a floor plan image to upload.");
        return;
      }

      setFileName(file.name);
      setIsUploading(true);
      setProgress(0);

      clearProgressInterval();
      intervalRef.current = window.setInterval(() => {
        setProgress((current) => {
          if (current >= 90) return current;
          return Math.min(90, current + MAX_PROGRESS_TICK);
        });
      }, PROGRESS_STEP_MS);

      const finishWithError = (message: string) => {
        clearProgressInterval();
        setIsUploading(false);
        setProgress(0);
        setError(message);
      };

      const finishWithSuccess = (dataUrl: string) => {
        clearProgressInterval();
        setProgress(100);
        window.setTimeout(() => {
          setIsUploading(false);
          onComplete(dataUrl, file.name);
        }, 180);
      };

      if (isPdf) {
        pdfToPngDataUrl(file)
          .then((dataUrl) => finishWithSuccess(dataUrl))
          .catch(() => {
            finishWithError("We couldn't read that PDF. Export its first page as an image and try again.");
          });
        return;
      }

      const reader = new FileReader();

      reader.onerror = () => {
        finishWithError("We couldn't read that image. Please try another file.");
      };

      reader.onload = () => {
        if (typeof reader.result !== "string" || reader.result.length === 0) {
          finishWithError("We couldn't read that image. Please try another file.");
          return;
        }
        finishWithSuccess(reader.result);
      };

      reader.readAsDataURL(file);
    },
    [clearProgressInterval, maxFileSizeBytes, maxFileSizeMB, onComplete],
  );

  const openFilePicker = () => {
    if (isDisabled) return;
    setError(null);
    inputRef.current?.click();
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    if (selected) handleFile(selected);
    // Allow selecting the same file again after an error.
    event.target.value = "";
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (isDisabled) return;
    setIsDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDisabled) event.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (isDisabled) return;

    const dropped = event.dataTransfer.files?.[0];
    if (dropped) {
      handleFile(dropped);
    } else {
      setError("Drop an image file to upload your floor plan.");
    }
  };

  /* --------------------------- Gate: signed out --------------------------- */
  if (!isSignedIn) {
    return (
      <div className="studio-card flex flex-col items-center gap-4 p-8 text-center sm:p-12">
        <span className="inline-flex size-12 items-center justify-center rounded-xl bg-brand-soft text-brand">
          <Lock className="size-6" aria-hidden="true" />
        </span>
        <div>
          <p className="heading-tight text-lg font-semibold text-ink">
            Sign in with Puter to upload your floor plan
          </p>
          <p className="mx-auto mt-1.5 max-w-sm text-sm leading-6 text-ink-muted">
            Roomify stores your projects securely in your Puter workspace.
          </p>
        </div>
        <Button
          variant="primary"
          size="md"
          onClick={() => void signIn()}
          leftIcon={<Lock className="size-4" aria-hidden="true" />}
        >
          Log In with Puter
        </Button>
      </div>
    );
  }

  /* ------------------------- Gate: uploads paused ------------------------- */
  if (!allowUploads) {
    return (
      <div className="studio-card flex flex-col items-center gap-4 p-8 text-center sm:p-12">
        <span className="inline-flex size-12 items-center justify-center rounded-xl bg-warning/10 text-warning">
          <PauseCircle className="size-6" aria-hidden="true" />
        </span>
        <div>
          <p className="heading-tight text-lg font-semibold text-ink">
            Uploads are temporarily paused by Admin
          </p>
          <p className="mx-auto mt-1.5 max-w-sm text-sm leading-6 text-ink-muted">
            The studio is performing maintenance. Please check back shortly.
          </p>
        </div>
      </div>
    );
  }

  /* ------------------------------ Dropzone ------------------------------- */
  const dropzoneClasses = [
    "studio-card flex flex-col items-center gap-4 p-8 text-center sm:p-12",
    "studio-transition outline-none",
    isDisabled
      ? "cursor-not-allowed opacity-80"
      : "cursor-pointer hover:border-brand/50 hover:bg-brand-soft/40",
    isDragging ? "border-brand bg-brand-soft ring-2 ring-brand/30" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="space-y-4">
      <div
        role="button"
        tabIndex={isDisabled ? -1 : 0}
        aria-disabled={isDisabled}
        aria-label="Upload a floor plan image"
        onClick={openFilePicker}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openFilePicker();
          }
        }}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={dropzoneClasses}
      >
        <span
          className={[
            "inline-flex size-14 items-center justify-center rounded-2xl studio-transition",
            isDragging ? "bg-brand text-white" : "bg-brand-soft text-brand",
          ].join(" ")}
        >
          {isDragging ? (
            <ImagePlus className="size-7" aria-hidden="true" />
          ) : (
            <UploadCloud className="size-7" aria-hidden="true" />
          )}
        </span>

        <div>
          <p className="heading-tight text-lg font-semibold text-ink">
            {isUploading
              ? "Reading your floor plan…"
              : isDragging
                ? "Drop your floor plan to upload"
                : "Drag & drop your floor plan here"}
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-ink-muted">
            {isUploading ? (
              <>
                Processing{" "}
                <span className="font-medium text-ink">{fileName}</span>{" "}
                as a secure Base64 image.
              </>
            ) : (
              <>
                or click to browse. JPG, PNG, WEBP, or PDF up to {maxFileSizeMB} MB.
              </>
            )}
          </p>
        </div>

        {!isUploading ? (
          <Button
            variant="primary"
            size="md"
            onClick={(event) => {
              event.stopPropagation();
              openFilePicker();
            }}
            disabled={isDisabled}
            leftIcon={<UploadCloud className="size-4" aria-hidden="true" />}
          >
            Choose Floor Plan
          </Button>
        ) : (
          <div className="w-full max-w-sm space-y-2" aria-live="polite">
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
              className="h-2 w-full overflow-hidden rounded-full bg-line"
            >
              <div
                className="h-full rounded-full bg-brand studio-transition"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span className="truncate font-medium text-ink">{fileName}</span>
              <span className="font-mono tabular-nums">{progress}%</span>
            </div>
          </div>
        )}

        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_ATTR}
          className="sr-only"
          tabIndex={-1}
          onChange={handleInputChange}
          disabled={isDisabled}
        />
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}
