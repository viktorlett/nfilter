"use client";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from "react";
import { useI18n } from "@/i18n/client";
import { isBlank, toEmailHtml } from "@/lib/rich-text";

/** Typography for rich-text email HTML (Tailwind's reset removes list bullets, heading sizes, ...). */
export const RICH_TEXT_CLASS =
  "break-words [&_p]:my-1 [&_h1]:my-2 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:my-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:my-2 [&_h3]:font-semibold " +
  "[&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_blockquote]:my-1 [&_blockquote]:border-l-2 [&_blockquote]:border-line-strong [&_blockquote]:pl-3 [&_blockquote]:text-ink-muted " +
  "[&_a]:text-accent-strong [&_a]:underline [&_code]:rounded [&_code]:bg-surface-muted [&_code]:px-1 [&_code]:font-mono [&_code]:text-xs [&_hr]:my-2 [&_hr]:border-line";

/** Shows a sanitized rich-text (or plain-text) email body. */
export function RichTextView({ html, className }: { html: string; className?: string }) {
  return <div className={`${RICH_TEXT_CLASS} ${className ?? ""}`} dangerouslySetInnerHTML={{ __html: toEmailHtml(html) }} />;
}

export type RichTextHandle = {
  /** Inserts text (e.g. "{{first_name}}") at the cursor. */
  insert(text: string): void;
};

type Props = {
  /** HTML from the editor, or the plain text of an older template; "" when empty. */
  value: string;
  onChange: (html: string) => void;
  ref?: Ref<RichTextHandle>;
  minHeight?: string;
};

/** The email body editor: bold, italic, underline, strike, headings, lists, quotes and links. Writes HTML. */
export function RichTextEditor({ value, onChange, ref, minHeight = "9rem" }: Props) {
  // The last HTML this editor reported, to tell its own changes from a new value set from outside.
  const emitted = useRef(value);
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] }, codeBlock: false, link: { openOnClick: false, autolink: true, defaultProtocol: "https" } })],
    content: toEmailHtml(value),
    editorProps: {
      attributes: {
        class: `${RICH_TEXT_CLASS} px-3.5 py-2.5 text-sm text-ink focus:outline-none`,
        style: `min-height:${minHeight}`,
      },
    },
    onUpdate: ({ editor }) => {
      const html = editor.isEmpty || isBlank(editor.getHTML()) ? "" : editor.getHTML();
      emitted.current = html;
      onChange(html);
    },
  });

  // A template or saved action was picked: show its body.
  useEffect(() => {
    if (!editor || value === emitted.current) return;
    emitted.current = value;
    editor.commands.setContent(toEmailHtml(value), { emitUpdate: false });
  }, [editor, value]);

  useImperativeHandle(ref, () => ({ insert: (text) => editor?.chain().focus().insertContent(text).run() }), [editor]);

  return (
    <div className="rounded-field bg-surface ring-1 ring-line transition focus-within:ring-2 focus-within:ring-accent/60">
      {editor && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const { t } = useI18n();
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      heading: e.isActive("heading", { level: 2 }),
      bulletList: e.isActive("bulletList"),
      orderedList: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      link: e.isActive("link"),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();

  function editLink() {
    const current = (editor.getAttributes("link").href as string | undefined) ?? "";
    const href = window.prompt(t("editor.linkPrompt"), current || "https://");
    if (href === null) return;
    if (!href.trim() || href.trim() === "https://") chain().extendMarkRange("link").unsetLink().run();
    else chain().extendMarkRange("link").setLink({ href: href.trim() }).run();
  }

  return (
    <div role="toolbar" aria-label={t("editor.toolbar")} className="flex flex-wrap items-center gap-0.5 border-b border-line px-1.5 py-1">
      <Tool label={t("editor.bold")} active={state.bold} onClick={() => chain().toggleBold().run()}>
        <span className="font-bold">B</span>
      </Tool>
      <Tool label={t("editor.italic")} active={state.italic} onClick={() => chain().toggleItalic().run()}>
        <span className="italic">I</span>
      </Tool>
      <Tool label={t("editor.underline")} active={state.underline} onClick={() => chain().toggleUnderline().run()}>
        <span className="underline">U</span>
      </Tool>
      <Tool label={t("editor.strike")} active={state.strike} onClick={() => chain().toggleStrike().run()}>
        <span className="line-through">S</span>
      </Tool>
      <Sep />
      <Tool label={t("editor.heading")} active={state.heading} onClick={() => chain().toggleHeading({ level: 2 }).run()}>
        H
      </Tool>
      <Tool label={t("editor.bulletList")} active={state.bulletList} onClick={() => chain().toggleBulletList().run()}>
        •
      </Tool>
      <Tool label={t("editor.orderedList")} active={state.orderedList} onClick={() => chain().toggleOrderedList().run()}>
        1.
      </Tool>
      <Tool label={t("editor.quote")} active={state.quote} onClick={() => chain().toggleBlockquote().run()}>
        ❝
      </Tool>
      <Tool label={t("editor.link")} active={state.link} onClick={editLink}>
        🔗
      </Tool>
      <Sep />
      <Tool label={t("editor.undo")} disabled={!state.canUndo} onClick={() => chain().undo().run()}>
        ↶
      </Tool>
      <Tool label={t("editor.redo")} disabled={!state.canRedo} onClick={() => chain().redo().run()}>
        ↷
      </Tool>
    </div>
  );
}

function Tool({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      // Keep the editor's selection when the button is clicked.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`inline-flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-xs transition disabled:opacity-40 ${
        active ? "bg-ink text-white" : "text-ink-muted hover:bg-surface-muted hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

const Sep = () => <span aria-hidden className="mx-1 h-4 w-px bg-line" />;
