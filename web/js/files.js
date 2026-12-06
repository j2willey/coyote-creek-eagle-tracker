// File picking for the Proposal pages (intake, update): one row per file (picker + "what is this"),
// checked the moment a file is chosen, so a Scout never waits for an upload that will be refused.
// A PDF over the limit is shrunk right there in the browser (pdfShrink.js: oversized photos resampled; text,
// signatures and form fields untouched); the smaller copy is what gets uploaded (2026-11-30).
// The limit must match Settings → maxUploadMB (the script checks again on its side).
export const MAX_MB = 20;
export const ACCEPT = '.pdf,.pptx,.docx,.jpg,.jpeg,.png,.heic';
const EXTS = ACCEPT.split(',').map(e => e.slice(1));

export const sizeText = (b) => b >= 1024 * 1024 ? (b / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';

/** '' if the file can be sent, else a short reason. */
export function fileProblem(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!EXTS.includes(ext)) return `${file.name}: .${ext} files can't be sent. Save it as PDF (or DOCX, PPTX, JPG, PNG) first.`;
  if (!file.size) return `${file.name} is empty.`;
  if (file.size > MAX_MB * 1024 * 1024) return `${file.name} is ${sizeText(file.size)}; the limit is ${MAX_MB} MB per file.`;
  return '';
}

const SHRINK_HELP = `
  <details class="help"><summary>How to make it smaller</summary>
  <p>Large files are almost always full-size photos inside the document.</p>
  <ul>
    <li><b>Word or PowerPoint:</b> click a picture → <i>Picture Format → Compress Pictures</i>, untick “only this picture”,
      choose <i>Email (96 ppi)</i> or <i>Web (150 ppi)</i>, then save or export the PDF again.</li>
    <li><b>Google Docs or Slides:</b> <i>File → Download → PDF</i> is usually much smaller.</li>
    <li><b>A PDF you already have:</b> Adobe Acrobat → <i>Reduce File Size</i>, or on a Mac: open in Preview →
      <i>File → Export</i> → Quartz Filter <i>Reduce File Size</i>.</li>
    <li>Or leave the photos out of the Proposal and attach a few as separate <b>Photo</b> files.</li>
  </ul><p><a href="/proposal-guide" target="_blank" rel="noopener">Full guide: preparing your Proposal file</a></p></details>`;

const isPdf = (f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';

/** Add a file row to `container`. Returns the row; row.check() re-validates (true = OK or empty). */
export function addFileRow(container, tags, tag) {
  const row = document.createElement('div');
  const line = document.createElement('div');
  line.className = 'filerow';
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: ACCEPT });
  const sel = document.createElement('select');
  sel.setAttribute('aria-label', 'What is this file?');
  tags.forEach(t => sel.add(new Option(t === 'ESSPP' ? 'ESSPP (Proposal)' : t, t, false, t === tag)));
  const note = Object.assign(document.createElement('div'), { className: 'filenote' });
  note.setAttribute('role', 'status');
  line.append(input, sel);
  row.append(line, note);
  let shrunk = null, shrinking = false, shrinkNote = '', pick = 0;
  const show = (cls, text) => { note.className = 'filenote ' + cls; note.textContent = text; };
  row.file = () => shrunk || input.files[0];
  row.check = () => {
    const f = row.file();
    if (!f) { note.innerHTML = ''; return true; }
    if (shrinking) { show('muted', note.textContent || 'Making it smaller…'); return false; }
    const p = fileProblem(f);
    if (!p) { show(shrinkNote ? 'ok' : 'muted', shrinkNote || sizeText(f.size)); return true; }
    show('err', (shrinkNote ? shrinkNote + ' ' : '') + p);
    if (f.size > MAX_MB * 1024 * 1024) note.insertAdjacentHTML('beforeend', SHRINK_HELP);
    return false;
  };
  input.addEventListener('change', async () => {
    const mine = ++pick, f = input.files[0];
    shrunk = null; shrinkNote = ''; shrinking = false;
    if (!f || !isPdf(f) || f.size <= MAX_MB * 1024 * 1024 || fileProblem({ name: f.name, size: 1 })) { row.check(); return; }
    shrinking = true;
    show('muted', `${f.name} is ${sizeText(f.size)}, over the ${MAX_MB} MB limit. Making it smaller (resizing the photos inside)…`);
    try {
      const { shrinkPdfFile } = await import('./pdfShrink.js');
      const { file, result, smaller } = await shrinkPdfFile(f, {
        onProgress: (d, t) => { if (mine === pick) show('muted', `Making ${f.name} smaller… checking image ${d} of ${t}`); }
      });
      if (mine !== pick) return;
      if (smaller) { shrunk = file; shrinkNote = `Made smaller: ${sizeText(f.size)} → ${sizeText(file.size)} (${result.changed.length} photo${result.changed.length === 1 ? '' : 's'} resized; text and signatures unchanged).`; }
      else shrinkNote = 'It could not be made smaller here (no oversized photos found).';
    } catch (e) {
      if (mine !== pick) return;
      shrinkNote = 'It could not be made smaller here (' + (e && e.message || 'error') + ').';
    }
    shrinking = false;
    row.check();
  });
  row.busy = () => shrinking;
  row.tag = () => sel.value;
  container.append(row);
  return row;
}

/** Chosen files of a container: [{file, tag}]; whether every row passes; busy: a file is still being made smaller. */
export function chosenFiles(container) {
  const rows = [...container.children].filter(r => r.check);
  const ok = rows.map(r => r.check()).every(Boolean);
  const busy = rows.some(r => r.busy && r.busy());
  return { ok, busy, files: rows.map(r => ({ file: r.file(), tag: r.tag() })).filter(x => x.file) };
}

export function readBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('Could not read ' + file.name));
    r.readAsDataURL(file);
  });
}

/** Progress text for one upload; warns that big files take a while on a phone. */
export const uploadText = (i, n, file) =>
  `Uploading file ${i + 1} of ${n}: ${file.name} (${sizeText(file.size)})…` + (file.size > 5 * 1024 * 1024 ? ' This can take a minute.' : '');

/**
 * Submission Check (2026-12-06): read a Proposal (ESSPP) PDF in this browser for the committee's automatic check
 * (web/js/proposalCheck.js; rules on the server, lib/proposalCheck.js). Nothing is shown to the Scout. Never throws and
 * gives up after 20 s: -> the JSON string for the upload's `check` field.
 */
export async function essppCheck(file) {
  try {
    const [{ proposalCheckJson }, { ensurePdfLibs }] = await Promise.all([import('./proposalCheck.js'), import('./pdfWorkshop.js')]);
    return await proposalCheckJson(file, ensurePdfLibs);
  } catch (e) {
    return JSON.stringify({ v: 1, error: 'check unavailable: ' + String((e && e.message) || e).slice(0, 150) });
  }
}
