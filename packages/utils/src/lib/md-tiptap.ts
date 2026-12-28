import type { JSONContent } from "@tiptap/react";
import type {
  Blockquote,
  Code,
  Heading,
  List,
  ListItem,
  Paragraph,
  PhrasingContent,
  RootContent,
} from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

type Marks = NonNullable<JSONContent["marks"]>;

/** Every piece of text inside an inline node, each with all of its marks. */
const convertInline = (
  node: PhrasingContent,
  marks: Marks = []
): JSONContent[] => {
  const convertChildren = (
    children: PhrasingContent[],
    mark: Marks[number]
  ): JSONContent[] =>
    children.flatMap((child) => convertInline(child, [...marks, mark]));

  switch (node.type) {
    case "strong": {
      return convertChildren(node.children, { type: "bold" });
    }
    case "emphasis": {
      return convertChildren(node.children, { type: "italic" });
    }
    case "delete": {
      return convertChildren(node.children, { type: "strike" });
    }
    case "link": {
      return convertChildren(node.children, {
        attrs: { href: node.url },
        type: "link",
      });
    }
    case "inlineCode": {
      // The editor allows no other mark on code, and a link matters more.
      const isLink = marks.some(({ type }) => type === "link");
      return [
        {
          marks: isLink ? marks : [{ type: "code" }],
          text: node.value,
          type: "text",
        },
      ];
    }
    case "break": {
      return [{ ...(marks.length > 0 && { marks }), text: " ", type: "text" }];
    }
    default: {
      return "value" in node
        ? [
            {
              ...(marks.length > 0 && { marks }),
              text: node.value,
              type: "text",
            },
          ]
        : [];
    }
  }
};

const INLINE_TYPES = new Set([
  "delete",
  "emphasis",
  "inlineCode",
  "link",
  "strong",
  "text",
]);

const convertChildren = (children: RootContent[]): JSONContent[] =>
  children.flatMap((child) =>
    INLINE_TYPES.has(child.type)
      ? convertInline(child as PhrasingContent)
      : [convertMdastNode(child)]
  );

const mdastToTipTap = {
  paragraph: (node: Paragraph): JSONContent => ({
    content: convertChildren(node.children),
    type: "paragraph",
  }),

  heading: (node: Heading): JSONContent => ({
    attrs: {
      level: node.depth,
    },
    content: convertChildren(node.children),
    type: "heading",
  }),

  blockquote: (node: Blockquote): JSONContent => ({
    content: convertChildren(node.children),
    type: "blockquote",
  }),

  // TODO parse language
  code: (node: Code): JSONContent => ({
    attrs: {
      language: null,
    },
    type: "codeBlock",
    ...(node.value ? { content: [{ text: node.value, type: "text" }] } : {}),
  }),

  break: (): JSONContent => ({
    type: "paragraph",
  }),

  list: (node: List): JSONContent => ({
    attrs: node.start
      ? {
          start: node.start,
          type: null,
        }
      : {},
    content: convertChildren(node.children),
    type: node.ordered ? "orderedList" : "bulletList",
  }),

  listItem: (node: ListItem): JSONContent => ({
    content: convertChildren(node.children),
    type: "listItem",
  }),

  thematicBreak: () => ({
    type: "horizontalRule",
  }),

  definition: () => {
    throw new Error("Function not implemented.");
  },
  footnoteDefinition: () => {
    throw new Error("Function not implemented.");
  },
  footnoteReference: () => {
    throw new Error("Function not implemented.");
  },
  html: () => {
    throw new Error("Function not implemented.");
  },
  image: () => {
    throw new Error("Function not implemented.");
  },
  imageReference: () => {
    throw new Error("Function not implemented.");
  },
  linkReference: () => {
    throw new Error("Function not implemented.");
  },
  table: () => {
    throw new Error("Function not implemented.");
  },
  tableCell: () => {
    throw new Error("Function not implemented.");
  },
  tableRow: () => {
    throw new Error("Function not implemented.");
  },
  yaml: (): JSONContent => {
    throw new Error("Function not implemented.");
  },
  // MDX-specific node types - skip or convert to text
  mdxTextExpression: (): JSONContent => ({
    type: "paragraph",
  }),
  mdxJsxTextElement: (): JSONContent => ({
    type: "paragraph",
  }),
  mdxFlowExpression: (): JSONContent => ({
    type: "paragraph",
  }),
  mdxJsxFlowElement: (): JSONContent => ({
    type: "paragraph",
  }),
  mdxjsEsm: (): JSONContent => ({
    type: "paragraph",
  }),
};

function convertMdastNode(node: RootContent): JSONContent {
  const converter = (
    mdastToTipTap as Record<string, (node: unknown) => JSONContent>
  )[node.type];
  if (!converter) {
    throw new Error("Function not implemented.");
  }
  return converter(node);
}

const parseBlocks = (str: string): RootContent[] =>
  unified().use(remarkParse).use(remarkGfm).parse(str).children;

/** Leaves out the blocks a message can't have, such as tables. */
export const parse = (str: string): JSONContent[] =>
  parseBlocks(str).flatMap((block) => {
    try {
      return [convertMdastNode(block)];
    } catch {
      return [];
    }
  });

/** Like `parse`, but throws when it would leave something out. */
export const parseStrict = (str: string): JSONContent[] =>
  parseBlocks(str).map((block) => convertMdastNode(block));
