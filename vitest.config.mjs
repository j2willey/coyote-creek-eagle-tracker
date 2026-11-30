// The PDF tests (pdfEngine, pdfPaperwork) build, sign and flatten real workbooks; on a busy machine one can take well
// over vitest's 5 s default, which failed a deploy (2026-11-29). 30 s still catches a test that truly hangs.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { testTimeout: 30000, hookTimeout: 30000 }
});
