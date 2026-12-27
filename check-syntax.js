import fs from 'fs';
import ts from 'typescript';

const content = fs.readFileSync('app/page.tsx', 'utf8');
const sourceFile = ts.createSourceFile('page.tsx', content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

const diagnostics = sourceFile.parseDiagnostics;
console.log('Diagnostics count:', diagnostics.length);
diagnostics.slice(0, 5).forEach(d => {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(d.start);
  console.log(`Error at line ${line + 1}, col ${character + 1}: ${d.messageText}`);
});
