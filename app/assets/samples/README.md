# Samples (T25)

Three saved results the app opens offline, each with the screenshot it came from. They are real results from the backend, never edited. The app labels each one "Saved result · analysed {date}". "Run again live" re-sends the screenshot.

For each sample (dev captures only; choose one DATED, one SEVERAL MOMENTS or CAN'T DATE, and one more):

1. Check the screenshot against the deployed backend (the app, or `curl.exe -F "image=@<file>" <API>/v1/checks`).
2. Save the full JSON response as `assets/samples/<key>.json`. That is the same JSON as `GET <API>/v1/checks/<id>`. Do not edit it: the app validates it and leaves out a file that does not validate.
3. Copy the screenshot as `assets/samples/<key>.png` (or `.jpg` / `.webp`). Check it shows nothing private.
4. Add an entry in `src/samples/index.ts` (the comment there shows the form), then rebuild.

The JSON contains the evidence bundle, including its hash, so anyone can compare a sample with `GET /r/<hash>.json` once a receipt is published.
