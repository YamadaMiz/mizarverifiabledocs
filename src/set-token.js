import { ExternalTokenizer } from "@lezer/lr";
import { SetAssignmentKeyword, SetTypeKeyword } from "./mizar-parser.terms.js";

function isLetter(code) {
  return (65 <= code && code <= 90) || (97 <= code && code <= 122) || code === 95;
}

function isWordPart(code) {
  return isLetter(code) || (48 <= code && code <= 57) || code === 39;
}

function skipTrivia(input, offset) {
  for (;;) {
    const code = input.peek(offset);
    if (code === 32 || (9 <= code && code <= 13)) {
      offset++;
    } else if (code === 58 && input.peek(offset + 1) === 58) {
      while (input.peek(offset) >= 0 && input.peek(offset) !== 10 && input.peek(offset) !== 13) offset++;
    } else {
      return offset;
    }
  }
}

// A set statement starts with “set name =”. A type occurrence has no such binding.
export const setKeyword = new ExternalTokenizer(input => {
  if (input.next !== 115 || input.peek(1) !== 101 || input.peek(2) !== 116 || isWordPart(input.peek(3))) return;
  let offset = skipTrivia(input, 3);
  let assignment = false;
  if (isLetter(input.peek(offset))) {
    while (isWordPart(input.peek(offset))) offset++;
    const equals = skipTrivia(input, offset);
    assignment = input.peek(equals) === 61 && input.peek(equals + 1) !== 62;
  }
  input.advance(3);
  input.acceptToken(assignment ? SetAssignmentKeyword : SetTypeKeyword);
});
