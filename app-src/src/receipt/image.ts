/**
 * The checked image's bytes as base64, to publish with a receipt when the user chooses to
 * (B1 Privacy: opt-in per receipt). React Native's fetch reads file:// and content:// URIs;
 * the server checks the bytes are the checked image (SHA-256) before accepting them.
 */
export async function readBase64(uri: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('image_unreadable'));
    r.readAsDataURL(blob);
  });
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
}
