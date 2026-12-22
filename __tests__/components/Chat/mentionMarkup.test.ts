import {
  applyPlainTextEdit,
  insertMentionMarkup,
  markupToPlain,
} from "@components/components/Chat/mentionMarkup";

const ANN = "[@Ann Lee](ann)";
const edit = (markup: string, next: string) =>
  applyPlainTextEdit(markup, markupToPlain(markup), next);

it("types into an empty box, at the end and in the middle", () => {
  expect(edit("", "a")).toBe("a");
  expect(edit("a", "ab")).toBe("ab");
  expect(edit("abcd", "abXcd")).toBe("abXcd");
  expect(edit("abcd", "Xabcd")).toBe("Xabcd");
});

it("deletes only what was deleted", () => {
  expect(edit("abcd", "abd")).toBe("abd");
  expect(edit("abcd", "")).toBe("");
});

it("keeps mentions when the text around them changes", () => {
  expect(edit(`hi ${ANN} ok`, "hi @Ann Lee ok!")).toBe(`hi ${ANN} ok!`);
  expect(edit(`hi ${ANN} ok`, "hey @Ann Lee ok")).toBe(`hey ${ANN} ok`);
  expect(edit(ANN, "x@Ann Lee")).toBe(`x${ANN}`);
  expect(edit(ANN, "@Ann Lee ")).toBe(`${ANN} `);
});

it("turns an edited mention into the text that is shown", () => {
  expect(edit(`hi ${ANN} ok`, "hi @Ann ee ok")).toBe("hi @Ann ee ok");
  expect(edit(`hi ${ANN} ok`, "hi @AnXn Lee ok")).toBe("hi @AnXn Lee ok");
});

it("always ends with the text that is shown", () => {
  const start = `a ${ANN}${ANN} bc ${ANN}`;
  const plain = markupToPlain(start);
  for (let from = 0; from <= plain.length; from++)
    for (let to = from; to <= plain.length; to++)
      for (const typed of ["", "Z", "ZY"]) {
        const next = plain.slice(0, from) + typed + plain.slice(to);
        expect(markupToPlain(edit(start, next))).toBe(next);
      }
});

it("puts a picked mention in place of what was typed for it", () => {
  expect(
    insertMentionMarkup("hi @An ok", "hi @An ok", 3, 6, "Ann Lee", "ann"),
  ).toBe(`hi ${ANN}  ok`);
  expect(insertMentionMarkup("@", "@", 0, 1, "Ann Lee", "ann")).toBe(`${ANN} `);
});
