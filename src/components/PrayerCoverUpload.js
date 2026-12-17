"use client";

import { useRef } from "react";
import { isInternalUploadUrl } from "@/lib/card-meta";
import { isDefaultThumbnailUrl } from "@/lib/default-thumbnail";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export default function PrayerCoverUpload({ image, onChange, onStatus, onUploadingChange, disabled }) {
  const uploading = useRef(false);
  const hasCover = Boolean(image && !isDefaultThumbnailUrl(image));

  const handleUpload = async (event) => {
    const [file] = event.target.files ?? [];
    event.target.value = "";
    if (!file || disabled || uploading.current) return;
    if (!file.type.startsWith("image/") || file.size > MAX_UPLOAD_BYTES) {
      onStatus({ type: "error", message: "請選擇 10 MB 以內的圖片。" });
      return;
    }

    uploading.current = true;
    onUploadingChange(true);
    onStatus({ type: "info", message: "封面上傳中…" });
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/upload-image", { method: "POST", body });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !isInternalUploadUrl(result.url)) {
        throw new Error(result.message || "封面上傳失敗，請再試一次。");
      }
      onChange(result.url);
      onStatus({ type: "success", message: "已上傳封面照片。" });
    } catch (error) {
      onStatus({ type: "error", message: error.message || "封面上傳失敗，請再試一次。" });
    } finally {
      uploading.current = false;
      onUploadingChange(false);
    }
  };

  return (
    <div className="prayer-cover-upload">
      <label>
        <span>{hasCover ? "更換封面照片" : "上傳封面照片"}</span>
        <input type="file" accept="image/*" onChange={handleUpload} disabled={disabled} />
        <small className="cp-helper">可上傳一張照片，大小上限 10 MB。未上傳時會使用系統封面。</small>
      </label>
      {hasCover ? (
        <div className="prayer-cover-upload__preview">
          <img src={image} alt="目前的封面照片" />
          <button type="button" className="button button--ghost" disabled={disabled} onClick={() => onChange("")}>
            移除照片
          </button>
        </div>
      ) : null}
      <style jsx>{`
        .prayer-cover-upload {
          display: grid;
          gap: 0.75rem;
          min-width: 0;
        }

        .prayer-cover-upload input {
          max-width: 100%;
        }

        .prayer-cover-upload__preview {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 0.75rem;
        }

        .prayer-cover-upload__preview img {
          width: 8rem;
          aspect-ratio: 4 / 3;
          object-fit: cover;
          border-radius: var(--radius-md);
        }
      `}</style>
    </div>
  );
}
