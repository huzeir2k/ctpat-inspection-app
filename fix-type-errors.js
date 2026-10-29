/**
 * Fixes the three spots behind the 7 TypeScript errors, by exact text replacement.
 * It does not depend on the lines around them, so it works even when a patch would not.
 * Safe to run twice: a spot that is already fixed is reported and left alone.
 *
 * Run from the repository root (the folder containing ctpat-inspection):
 *   node fix-type-errors.js
 */
const fs = require('fs');
const path = require('path');

const APP = path.join('ctpat-inspection', 'app');

const EDITS = [
  {
    file: path.join(APP, 'services', 'EmailService.ts'),
    why: "the phone's mail app status names do not exist in the library",
    changes: [
      { from: 'MailComposer.SendStatus.Sent', to: 'MailComposer.MailComposerStatus.SENT' },
      { from: 'MailComposer.SendStatus.Saved', to: 'MailComposer.MailComposerStatus.SAVED' },
    ],
  },
  {
    file: path.join(APP, 'services', 'SignatureService.ts'),
    why: 'a file that is not there has no modification time',
    changes: [
      {
        from: 'savedAt: fileInfo.modificationTime ? new Date(fileInfo.modificationTime * 1000).toISOString() : new Date().toISOString(),',
        to: 'savedAt: fileInfo.exists && fileInfo.modificationTime ? new Date(fileInfo.modificationTime * 1000).toISOString() : new Date().toISOString(),',
      },
    ],
  },
  {
    file: path.join(APP, 'views', 'SettingsView.tsx'),
    why: 'the request statistics pop-up read fields that do not exist',
    changes: [
      {
        from: '`Total Requests: ${stats.total}\\nSuccessful: ${stats.successful}\\nFailed: ${stats.failed}\\nAvg Duration: ${stats.avgDuration}ms`',
        to: '`Total Requests: ${stats.totalRequests}\\nLogged: ${stats.totalLogs}\\nAvg Duration: ${stats.avgDuration}ms`',
      },
    ],
  },
];

const countOf = (text, piece) => text.split(piece).length - 1;

let problems = 0;
for (const { file, why, changes } of EDITS) {
  if (!fs.existsSync(file)) {
    console.log(`MISSING  ${file}\n         Run this from the repository root.`);
    problems += 1;
    continue;
  }

  let text = fs.readFileSync(file, 'utf8');
  let changed = false;

  for (const { from, to } of changes) {
    const found = countOf(text, from);
    if (found === 1) {
      text = text.replace(from, () => to); // a function, so "$" in the text is not special
      changed = true;
      console.log(`FIXED    ${file}: ${why}`);
    } else if (found === 0 && countOf(text, to) >= 1) {
      console.log(`ALREADY  ${file}: ${why}`);
    } else {
      console.log(`NOT FOUND ${file}: ${why}\n         The file differs from what was expected (${found} matches). Edit it by hand.`);
      problems += 1;
    }
  }

  if (changed) fs.writeFileSync(file, text);
}

console.log(problems === 0 ? '\nDone. Now run: cd ctpat-inspection && npx tsc --noEmit' : `\n${problems} problem(s). Nothing was guessed; send me the messages above.`);
process.exit(problems === 0 ? 0 : 1);
