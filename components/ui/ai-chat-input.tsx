"use client";

import {useEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";

// The workshop change box. Same expanding card as the chat input: a pill that
// opens into a field, photo strip, and send button. Piece chips replace the
// model picker. There is no microphone: a missed permission must not invent text.
export interface WorkshopPhoto {
  url: string;
  name: string;
}

export interface PromptInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  chips: string[];
  onRemoveChip: (index: number) => void;
  photos: WorkshopPhoto[];
  onRemovePhoto: (index: number) => void;
  onFiles: (files: File[]) => void;
  busy?: boolean;
  reply?: string;
  kept?: boolean;
  placeholder?: string;
  maxPhotos?: number;
}

const SPRING = "cubic-bezier(0.175, 0.885, 0.32, 1.275)";

export function PromptInput({
  value,
  onChange,
  onSubmit,
  chips,
  onRemoveChip,
  photos,
  onRemovePhoto,
  busy = false,
  placeholder = "Add, remove, or change a piece…",
  maxPhotos = 3,
}: PromptInputProps) {
  const [expanded, setExpanded] = useState(false);
  const [smooth, setSmooth] = useState(false);
  const [preview, setPreview] = useState<{url: string; name: string; rect: DOMRect} | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const hasWork = value.trim() !== "" || photos.length > 0;
  const open = expanded || hasWork || chips.length > 0;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    // The closed pill is one line, sized by CSS. Measuring it from a zero height
    // collapses the line into the padding and slices the letters in half.
    if (!open) {
      el.style.height = "";
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.max(68, Math.min(el.scrollHeight, 160))}px`;
  }, [value, open]);

  useEffect(() => {
    if (!preview) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setPreview(null);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [preview]);

  const ease = smooth ? "0.15s ease-out" : `0.4s ${SPRING}`;

  return (
    <div className="prompt-anchor" data-expanded={open ? "true" : "false"} data-busy={busy ? "true" : "false"} data-smooth={smooth ? "true" : "false"} style={{transition: `width ${ease}`}}>
      <div className="prompt-photos" data-open={photos.length && open ? "true" : "false"} style={{transition: `height ${ease}`}} aria-hidden={photos.length === 0}>
        <div className="prompt-photo-row">
          {photos.map((photo, index) => (
            <button
              key={photo.url}
              type="button"
              className="prompt-thumb"
              style={{animationDelay: `${index * 35}ms`}}
              aria-label={`Open preview of ${photo.name}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setPreview({url: photo.url, name: photo.name, rect});
              }}
            >
              <img src={photo.url} alt={photo.name} draggable={false} />
              <span
                role="button"
                tabIndex={-1}
                aria-label={`Remove ${photo.name}`}
                className="prompt-thumb-x"
                onMouseDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  setSmooth(true);
                  onRemovePhoto(index);
                }}
              >
                ×
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="prompt-card" data-open={open ? "true" : "false"} data-busy={busy ? "true" : "false"} aria-busy={busy} style={{transition: `height ${ease}, border-radius ${ease}`}}>
        <textarea
          ref={textareaRef}
          data-ws-ask-text=""
          value={value}
          placeholder={placeholder}
          aria-label="Describe a change to the drawing"
          maxLength={500}
          disabled={busy}
          rows={1}
          onFocus={() => {
            setSmooth(false);
            setExpanded(true);
          }}
          onChange={(event) => {
            setSmooth(true);
            onChange(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              if (hasWork && !busy) onSubmit();
            }
          }}
        />
        <div className="prompt-actions" data-open={open ? "true" : "false"}>
          <div className="prompt-chips">
            {chips.map((label, index) => (
              <span className="prompt-chip" key={`${label}-${index}`}>
                {label}
                <button type="button" aria-label={`Remove ${label} from this change`} disabled={busy} onClick={() => onRemoveChip(index)}>
                  ×
                </button>
              </span>
            ))}
          </div>
          <button
            type="button"
            className="prompt-plus"
            aria-label="Add a photo of the piece"
            disabled={busy || photos.length >= maxPhotos}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => fileRef.current?.click()}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M7 2.5V11.5M2.5 7H11.5" />
            </svg>
          </button>
        </div>
        {busy && <span className="prompt-buffer" data-ws-buffer="" aria-hidden="true" />}
        <button
          type="button"
          className="prompt-send"
          data-ws-ask-send=""
          aria-label="Apply"
          data-busy={busy ? "true" : "false"}
          disabled={!hasWork || busy}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onSubmit()}
        >
          {busy ? (
            <span className="prompt-spin" aria-hidden="true" />
          ) : (
            <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M7 12V2M7 2L2.5 6.5M7 2L11.5 6.5" />
            </svg>
          )}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          data-ws-ask-file=""
          tabIndex={-1}
        />
      </div>

      <p className="prompt-note" data-ws-ask-note="" hidden={photos.length === 0}>
        A photo sets the look. Type the size if you know it.
      </p>

      {preview &&
        createPortal(
          <PhotoPreview photo={preview} onClose={() => setPreview(null)} />,
          document.querySelector(".workshop") ?? document.body,
        )}
    </div>
  );
}

function PhotoPreview({photo, onClose}: {photo: {url: string; name: string; rect: DOMRect}; onClose: () => void}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const maxW = Math.min(window.innerWidth * 0.86, 560);
  const maxH = Math.min(window.innerHeight * 0.78, 720);
  return (
    <div className="prompt-preview" data-open={open ? "true" : "false"} onClick={onClose} role="dialog" aria-modal="true" aria-label={photo.name}>
      <img
        src={photo.url}
        alt={photo.name}
        draggable={false}
        onClick={(event) => event.stopPropagation()}
        style={{maxWidth: maxW, maxHeight: maxH}}
      />
      <button type="button" aria-label="Close photo" onClick={onClose}>
        ×
      </button>
    </div>
  );
}
