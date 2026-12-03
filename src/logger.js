'use strict';

const levels = { INFO: 'INFO', WARN: 'WARN', ERROR: 'ERROR' };

function timestamp() {
  return new Date().toISOString();
}

function log(level, message, data) {
  const entry = `[${timestamp()}] [${level}] ${message}`;
  if (level === levels.ERROR) {
    console.error(entry, data !== undefined ? data : '');
  } else {
    console.log(entry, data !== undefined ? data : '');
  }
}

module.exports = {
  info:  (msg, data) => log(levels.INFO,  msg, data),
  warn:  (msg, data) => log(levels.WARN,  msg, data),
  error: (msg, data) => log(levels.ERROR, msg, data),
};
