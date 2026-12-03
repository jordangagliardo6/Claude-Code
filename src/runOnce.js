/**
 * Trigger a single manual run of the lead generation workflow.
 *
 * Usage:
 *   npm run run-once
 */

'use strict';

const { runWorkflow } = require('./workflow');

(async () => {
  const result = await runWorkflow();
  if (result.error) {
    process.exit(1);
  }
})();
