import { apiFetchBlob } from "./api";

export type ExportKind = "expenses" | "settlements";

/** Downloads a group's CSV export through the browser's normal "save file" flow. */
export async function downloadGroupCsv(groupId: string, kind: ExportKind): Promise<string> {
  const { blob, filename } = await apiFetchBlob(`/groups/${groupId}/export/${kind}.csv`);
  const name = filename ?? `${kind}.csv`;
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    // Give the browser a moment to start the download before freeing it.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return name;
}
