import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Stores each application on the server's disk:
 *   data/applications/<id>/application.json  (+ voice.webm | .m4a | .ogg)
 *
 * Works on any server with a persistent disk. Serverless hosts such as Vercel have
 * no persistent disk: there, replace this one function with a database + file store.
 */
export async function saveApplication(
  id: string,
  record: object,
  voices: { questionId: string; ext: string; bytes: Uint8Array }[] = [],
) {
  const dir = path.join(process.cwd(), "data", "applications", id);
  const file = path.join(dir, "application.json");

  // A retry after a dropped connection must not create or overwrite anything.
  if (await access(file).then(() => true, () => false)) return;

  await mkdir(dir, { recursive: true });
  for (const voice of voices) {
    await writeFile(path.join(dir, `voice-${voice.questionId}.${voice.ext}`), voice.bytes);
  }
  // Written last, so application.json only exists once the voice note is safe.
  await writeFile(file, JSON.stringify(record, null, 2), { flag: "wx" }).catch((e) => {
    if (e.code !== "EEXIST") throw e;
  });
}
