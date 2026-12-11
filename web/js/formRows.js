// Repeating input rows (Unit Board Members, "others to invite"), read without trusting the page's DOM shape.
//
// A password manager can add its own elements to a page: LastPass, for one, puts an icon element next to email
// fields. The Save handlers used to read each row as r.children[0..2] and every child of the list as a row, so an
// added element shifted the fields or turned up as a "row" with no inputs, and the handler failed before it sent
// anything. Nothing appeared on screen, and no request reached the server (a Unit Board Member save in Safari with
// LastPass, 2026-12-10). These helpers read a row's own input elements in order and skip children that have none.

/** Attributes that ask password managers and browser AutoFill to leave a field alone. */
export const NO_AUTOFILL = { autocomplete: 'off', 'data-lpignore': 'true', 'data-1p-ignore': 'true', 'data-bwignore': 'true', 'data-form-type': 'other' };

/** Mark one input (or each in a list) with NO_AUTOFILL. Returns what it was given. */
export function noAutofill(inputs) {
  const list = Array.isArray(inputs) ? inputs : [inputs];
  list.forEach((i) => { if (i && i.setAttribute) Object.entries(NO_AUTOFILL).forEach(([k, v]) => i.setAttribute(k, v)); });
  return inputs;
}

/**
 * The values of a list of input rows. container: the element whose children are the rows; keys: the field names,
 * in the order of each row's inputs (['name', 'email', 'phone']). Children with no inputs are skipped; a missing
 * input reads as ''. Values are strings, untrimmed.
 */
export function readRows(container, keys) {
  const out = [];
  for (const row of Array.from((container && container.children) || [])) {
    const inputs = Array.from(row.querySelectorAll ? row.querySelectorAll('input, select, textarea') : []);
    if (!inputs.length) continue;
    const o = {};
    keys.forEach((k, i) => { const v = inputs[i] ? inputs[i].value : ''; o[k] = v == null ? '' : String(v); });
    out.push(o);
  }
  return out;
}

/** Rows with anything typed in them (spaces only count as empty). */
export function filledRows(rows) {
  return rows.filter((r) => Object.values(r).some((v) => String(v).trim()));
}
