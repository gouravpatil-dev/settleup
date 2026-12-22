import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useConfirm } from "../hooks/useConfirm";
import { useToast } from "../hooks/useToast";
import {
  deleteReceipt,
  fetchReceipt,
  RECEIPT_ACCEPT,
  receiptFileProblem,
  uploadReceipt,
} from "../services/expenses";
import { errorMessage } from "../services/api";
import { InlineError } from "./ErrorState";
import { formatTimestampDate } from "../utils/date";
import { formatBytes } from "../utils/files";
import type { Expense } from "../types";


interface Props {
  groupId: string;
  expense: Expense;
  /** Uploader or group owner (or nobody has added one yet). The server checks too. */
  canManage: boolean;
  uploaderName: string | null;
  onChanged: () => unknown;
}

/**
 * Phase 12: the receipt on an expense. The file is fetched with the
 * session cookie and shown from a blob URL, because the API is on a
 * different origin from the app.
 */
export function ReceiptPanel({ groupId, expense, canManage, uploaderName, onChanged }: Props) {
  const toast = useToast();
  const confirm = useConfirm();
  const inputRef = useRef<HTMLInputElement>(null);
  // Tagged with the receipt version they belong to, so a replaced or
  // removed receipt never shows the previous file or error.
  const [loaded, setLoaded] = useState<
    { version: string; url: string; filename: string } | { version: string; error: string } | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);

  const receipt = expense.receipt;
  // Changes whenever the receipt is replaced, so the preview reloads.
  const version = receipt ? `${receipt.uploadedAt}-${receipt.size}` : null;

  useEffect(() => {
    if (!version) return;
    let cancelled = false;
    let url: string | null = null;
    fetchReceipt(groupId, expense.id)
      .then(({ blob, filename }) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setLoaded({ version, url, filename: filename ?? "receipt" });
      })
      .catch((err) => {
        if (!cancelled) {
          setLoaded({ version, error: errorMessage(err, "Could not load the receipt") });
        }
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [groupId, expense.id, version]);

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const chosen = e.target.files?.[0];
    e.target.value = ""; // choosing the same file again should still fire
    if (!chosen) return;
    const problem = receiptFileProblem(chosen);
    if (problem) {
      setActionError(problem);
      return;
    }
    setBusy("upload");
    setActionError(null);
    try {
      await uploadReceipt(groupId, expense.id, chosen);
      toast.success(receipt ? "Receipt replaced" : "Receipt added");
      await onChanged();
    } catch (err) {
      setActionError(errorMessage(err, "Could not upload the receipt"));
    } finally {
      setBusy(null);
    }
  }

  async function handleRemove() {
    const ok = await confirm({
      title: "Remove this receipt?",
      message: "The expense stays; only the attached file is deleted.",
      confirmLabel: "Remove receipt",
      danger: true,
    });
    if (!ok) return;
    setBusy("remove");
    setActionError(null);
    try {
      await deleteReceipt(groupId, expense.id);
      toast.success("Receipt removed");
      await onChanged();
    } catch (err) {
      setActionError(errorMessage(err, "Could not remove the receipt"));
    } finally {
      setBusy(null);
    }
  }

  const current = loaded && loaded.version === version ? loaded : null;
  const file = current && "url" in current ? current : null;
  const loadError = current && "error" in current ? current.error : null;
  const isPdf = receipt?.mimeType === "application/pdf";

  return (
    <section className="card receipt-card" aria-labelledby="receipt-heading">
      <div className="card-header">
        <div>
          <h2 id="receipt-heading">Receipt</h2>
          {receipt && (
            <p className="small muted">
              {isPdf ? "PDF" : "Photo"} · {formatBytes(receipt.size)} · added
              {uploaderName ? ` by ${uploaderName}` : ""} on {formatTimestampDate(receipt.uploadedAt)}
            </p>
          )}
        </div>
        {canManage && (
          <div className="page-actions">
            <input
              ref={inputRef}
              type="file"
              accept={RECEIPT_ACCEPT}
              onChange={handleFile}
              className="visually-hidden"
              aria-label={receipt ? "Replace receipt file" : "Receipt file"}
              tabIndex={-1}
            />
            <button
              type="button"
              className={receipt ? "btn-sm" : "btn-primary btn-sm"}
              onClick={() => inputRef.current?.click()}
              disabled={busy !== null}
            >
              {busy === "upload" ? "Uploading…" : receipt ? "Replace" : "Add receipt"}
            </button>
            {receipt && (
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={handleRemove}
                disabled={busy !== null}
              >
                {busy === "remove" ? "Removing…" : "Remove"}
              </button>
            )}
          </div>
        )}
      </div>

      {!receipt && (
        <p className="small muted">
          No receipt yet. Attach a photo or PDF of the bill (JPEG, PNG, WebP or PDF, up to 2 MB).
        </p>
      )}

      {receipt && loadError && <InlineError message={loadError} />}
      {receipt && !loadError && !file && <p className="small muted">Loading receipt…</p>}
      {receipt && file && (
        <div className="receipt-preview">
          {isPdf ? (
            <span className="receipt-pdf" aria-hidden="true">
              📄
            </span>
          ) : (
            <img src={file.url} alt={`Receipt for ${expense.description}`} />
          )}
          <div className="page-actions">
            <a className="btn btn-sm" href={file.url} target="_blank" rel="noreferrer">
              Open
            </a>
            <a className="btn btn-ghost btn-sm" href={file.url} download={file.filename}>
              Download
            </a>
          </div>
        </div>
      )}

      {actionError && (
        <div style={{ marginTop: "0.75rem" }}>
          <InlineError message={actionError} onDismiss={() => setActionError(null)} />
        </div>
      )}
    </section>
  );
}
