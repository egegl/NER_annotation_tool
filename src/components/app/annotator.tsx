"use client";

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { AnnotationResult, CaseData, ConfigNode, ControlTag, ParsedConfig } from '@/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { AnnotatorProvider, useAnnotator } from './controls/context';
import { TextObject, type TextPane } from './controls/TextObject';
import { ChoicesControl } from './controls/ChoicesControl';
import { TextAreaControl } from './controls/TextAreaControl';
import { RatingControl } from './controls/RatingControl';
import { RelationsControl } from './controls/RelationsControl';
import { RegionPanel } from './controls/RegionPanel';
import { RequiredMark } from './controls/RequiredMark';
import { cssStyle, nerHeaderNodeFor } from '@/lib/labelConfig';
import { useLocalStorageState } from '@/hooks/useLocalStorageState';

/** Case navigation the page lends to the keyboard shortcuts. */
export interface AnnotatorNav {
  next: () => void;
  prev: () => void;
  nextUnannotated: () => void;
}

interface AnnotatorProps {
  caseData: CaseData;
  config: ParsedConfig;
  onChange: (results: AnnotationResult[]) => void;
  /** Admin-set always-highlight keywords (free-form: newlines or commas). */
  adminKeywords?: string;
  /** True in the admin config preview: hides annotator-only tools (search etc.). */
  previewMode?: boolean;
  nav?: AnnotatorNav;
}

const DOC_CONTROL_TAGS = new Set(['Choices', 'TextArea', 'Rating']);
const TEXT_SIDE_TAGS = new Set(['Text', 'Labels', 'Relations']);

/** From this many document-level questions on, the annotator is in question
 * mode: each question is one compact row, choice hotkeys and the case keys
 * work, and on wide screens the text stays pinned beside them instead of above them. */
const QUESTION_MODE_MIN = 3;

/** A document-level control with the <Header> that titles it, if any. */
interface Question {
  node: ConfigNode;
  control: ControlTag;
  header: ConfigNode | null;
}

const contains = (node: ConfigNode, test: (n: ConfigNode) => boolean): boolean =>
  test(node) || node.children.some((c) => contains(c, test));

/** Everything about the layout that follows from the config alone. */
const planLayout = (config: ParsedConfig) => {
  // An NER section's header renders inside its text box (with the label bank),
  // so it is skipped at its original XML position.
  const nerHeaders = new Set(
    config.objects
      .map((o) => nerHeaderNodeFor(config, o.name))
      .filter((n): n is ConfigNode => n !== null),
  );

  const questions: Question[] = [];
  const visit = (node: ConfigNode) => {
    node.children.forEach((child, i) => {
      if (DOC_CONTROL_TAGS.has(child.tag)) {
        const control = config.controls.find((c) => c.name === child.attrs.name);
        if (control && !control.perRegion) {
          const prev = node.children[i - 1];
          const header = prev?.tag === 'Header' && !nerHeaders.has(prev) ? prev : null;
          questions.push({ node: child, control, header });
        }
      }
      visit(child);
    });
  };
  if (config.tree) visit(config.tree);

  const questionOf = new Map(questions.map((q) => [q.node, q]));
  const questionHeaders = new Set(
    questions.map((q) => q.header).filter((h): h is ConfigNode => h !== null),
  );
  const questionMode = questions.length >= QUESTION_MODE_MIN;

  // Side by side: the root's children go to the text side or the question side.
  // A header goes with whatever follows it. A child that mixes text and
  // questions cannot be split, so the config then stays stacked.
  let split: { textNodes: ConfigNode[]; questionNodes: ConfigNode[] } | null = null;
  if (questionMode && config.tree?.tag === 'View') {
    const children = config.tree.children;
    const kinds = children.map((n) => {
      const text = contains(n, (x) => TEXT_SIDE_TAGS.has(x.tag));
      const question = contains(n, (x) => questionOf.has(x));
      return text && question ? 'mixed' : text ? 'text' : question ? 'question' : 'none';
    });
    if (!kinds.includes('mixed') && kinds.includes('text') && kinds.includes('question')) {
      const textNodes: ConfigNode[] = [];
      const questionNodes: ConfigNode[] = [];
      children.forEach((n, i) => {
        const kind =
          kinds[i] !== 'none'
            ? kinds[i]
            : kinds.slice(i + 1).find((k) => k !== 'none') ??
              kinds.slice(0, i).reverse().find((k) => k !== 'none');
        (kind === 'text' ? textNodes : questionNodes).push(n);
      });
      split = { textNodes, questionNodes };
    }
  }

  // In the pinned text column, a text the questions are about keeps its full
  // height (up to a cap) and the other texts, the context, share what is left.
  const asked = new Set(questions.map((q) => q.control.toName));
  const names = config.objects.map((o) => o.name);
  const askedCount = names.filter((n) => asked.has(n)).length;
  const paneOf = (name: string): TextPane | undefined => {
    if (!split) return undefined;
    if (names.length < 2 || askedCount === 0 || askedCount === names.length) return 'fill';
    return asked.has(name) ? 'primary' : 'fill';
  };

  return {
    nerHeaders,
    questions,
    questionOf,
    questionHeaders,
    questionMode,
    split,
    paneOf,
    /** Choice questions, which a choice's hotkey can answer. */
    keyable: questions.filter((q) => q.control.type === 'Choices'),
  };
};

export function Annotator({ caseData, config, onChange, adminKeywords = '', previewMode = false, nav }: AnnotatorProps) {
  if (!config.valid) {
    return (
      <Card className="shadow-lg">
        <CardHeader>
          <CardTitle>Annotate</CardTitle>
          <CardDescription>The labeling configuration is invalid.</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Open <strong>Labeling Setup</strong> and fix the configuration to start annotating.
          </p>
          {config.errors.length > 0 && (
            <ul className="mt-2 list-disc list-inside text-sm text-destructive">
              {config.errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <AnnotatorProvider config={config} caseData={caseData} onChange={onChange} adminKeywords={adminKeywords} previewMode={previewMode}>
      <AnnotatorBody nav={nav} />
    </AnnotatorProvider>
  );
}

function AnnotatorBody({ nav }: { nav?: AnnotatorNav }) {
  const { config, previewMode, getDocResult, setDocResult } = useAnnotator();
  const plan = useMemo(() => planLayout(config), [config]);
  const { questionMode, keyable } = plan;
  // Keyboard answers and the pinned text are for the annotator, not the preview.
  const interactive = questionMode && !previewMode;

  const controlByName = (name?: string) =>
    config.controls.find((c) => c.name === name);
  const objectByName = (name?: string) =>
    config.objects.find((o) => o.name === name);

  // A new case starts at the top of the page.
  useEffect(() => {
    if (interactive) window.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard: a choice's own hotkey (<Choice hotkey="a">) picks it, the left
  // and right arrows move between cases, Enter goes to the next unannotated
  // case. Typing in a field or a dialog is left alone.
  const live = useRef({ keyable, nav, getDocResult, setDocResult });
  live.current = { keyable, nav, getDocResult, setDocResult };
  useEffect(() => {
    if (!interactive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (
        el &&
        (el.isContentEditable ||
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) ||
          el.closest('[role="dialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]'))
      ) {
        return;
      }
      const s = live.current;
      const letter = e.key.length === 1 ? e.key.toLowerCase() : '';
      for (const { control } of letter ? s.keyable : []) {
        const option = control.options.find((o) => o.hotkey?.toLowerCase() === letter);
        if (!option) continue;
        e.preventDefault();
        const current = s.getDocResult(control.name)?.value.choices ?? [];
        const choices =
          control.choice !== 'multiple'
            ? [option.value]
            : current.includes(option.value)
              ? current.filter((v) => v !== option.value)
              : [...current, option.value];
        s.setDocResult(control, { choices });
        return;
      }

      const nav = s.nav;
      if (!nav) return;
      // The case changes before this key press returns, so a key typed right
      // after it already belongs to the new case.
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        flushSync(() => nav.next());
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        flushSync(() => nav.prev());
      } else if (e.key === 'Enter') {
        // Enter on a focused button outside the questions keeps its usual meaning.
        if (el?.closest('button, a') && !el.closest('[data-question]')) return;
        e.preventDefault();
        flushSync(() => nav.nextUnannotated());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [interactive]);

  // Map each required doc-level control's preceding <Header> (its question text)
  // to the control, so the "Required" tag renders inline with the question
  // instead of on its own line above the control.
  const requiredHeaderFor = new Map<ConfigNode, ControlTag>();
  for (const q of plan.questions) {
    if (q.header && q.control.required) requiredHeaderFor.set(q.header, q.control);
  }
  const controlsWithHeaderMark = new Set(requiredHeaderFor.values());

  const controlBody = (c: ControlTag) =>
    c.type === 'Choices' ? (
      <ChoicesControl control={c} />
    ) : c.type === 'TextArea' ? (
      <TextAreaControl control={c} />
    ) : (
      <RatingControl control={c} />
    );

  /** One question as a row: its title and hint on the left, its answer on the right. */
  const renderQuestionRow = (q: Question, key: string) => {
    const c = q.control;
    const hint = q.header?.attrs.hint;
    return (
      <div
        key={key}
        data-question={c.name}
        className="flex flex-wrap items-start gap-x-4 gap-y-1.5 px-2.5 py-1.5"
      >
        {(q.header || c.required) && (
          <div className="min-w-[11rem] flex-1">
            <h3 className="flex flex-wrap items-center gap-x-1.5 text-sm font-semibold text-foreground">
              {q.header?.attrs.value}
              <RequiredMark control={c} compact />
            </h3>
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
          </div>
        )}
        <div className={c.type === 'TextArea' ? 'basis-full' : 'max-w-full shrink-0'}>
          {controlBody(c)}
        </div>
      </div>
    );
  };

  const renderNode = (node: ConfigNode, key: string): React.ReactNode => {
    switch (node.tag) {
      case 'View': {
        // A View that sets its own display (flex or grid, for texts side by
        // side) spaces its children with its own gap.
        const style = cssStyle(node.attrs.style);
        return (
          <div key={key} style={style} className={style?.display ? undefined : 'space-y-3'}>
            {node.children.map((c, i) => renderNode(c, `${key}-${i}`))}
          </div>
        );
      }
      case 'Header': {
        if (plan.nerHeaders.has(node)) return null;
        // In question mode a question's header is part of its row.
        if (questionMode && plan.questionHeaders.has(node)) return null;
        const reqControl = requiredHeaderFor.get(node);
        return (
          <div key={key}>
            <h3 className="flex items-center gap-2 text-base font-bold text-foreground">
              {node.attrs.value}
              {reqControl && <RequiredMark control={reqControl} />}
            </h3>
            {node.attrs.hint && <p className="text-sm text-muted-foreground">{node.attrs.hint}</p>}
          </div>
        );
      }
      case 'Text': {
        const obj = objectByName(node.attrs.name);
        return obj ? <TextObject key={key} object={obj} pane={plan.paneOf(obj.name)} /> : null;
      }
      case 'Labels':
        // The NER label bank renders inside its target <Text> (TextObject),
        // between the search toolbar and the note text, not at its XML position.
        return null;
      case 'Choices':
      case 'TextArea':
      case 'Rating': {
        const q = plan.questionOf.get(node);
        if (!q) return null; // per-region controls live in the region panel
        if (questionMode) return renderQuestionRow(q, key);
        // The "Required" tag renders next to the question <Header> when there is
        // one; otherwise it falls back to just above the control.
        if (controlsWithHeaderMark.has(q.control)) {
          return <React.Fragment key={key}>{controlBody(q.control)}</React.Fragment>;
        }
        return (
          <div key={key} className="space-y-1.5">
            <RequiredMark control={q.control} />
            {controlBody(q.control)}
          </div>
        );
      }
      case 'Relations': {
        const c = controlByName(node.attrs.name) ?? config.controls.find((x) => x.type === 'Relations');
        return c ? <RelationsControl key={key} control={c} /> : null;
      }
      // Option tags + styling are handled by their parent control.
      case 'Label':
      case 'Choice':
      case 'Relation':
      case 'Style':
        return null;
      default:
        return (
          <React.Fragment key={key}>
            {node.children.map((c, i) => renderNode(c, `${key}-${i}`))}
          </React.Fragment>
        );
    }
  };

  // Share of the row the text column takes; the annotator drags the divider.
  const splitRef = useRef<HTMLDivElement>(null);
  const [splitAt, setSplitAt] = useLocalStorageState<number>('bmi.splitAt', SPLIT_DEFAULT);

  const showPanel = config.controls.some(
    (c) => c.type === 'Labels' || c.type === 'Relations' || c.perRegion,
  );

  return (
    <div className="contents">
      <Card className="shadow-lg">
        <CardContent className="p-3 space-y-3">
          {plan.split && !previewMode ? (
            <div
              ref={splitRef}
              className="grid gap-y-3 xl:grid-cols-[minmax(0,var(--text-fr))_1.25rem_minmax(0,var(--question-fr))]"
              style={{ '--text-fr': `${splitAt}fr`, '--question-fr': `${1 - splitAt}fr` } as React.CSSProperties}
            >
              <div className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-16 xl:max-h-[calc(100vh-6.5rem)] xl:self-start xl:overflow-y-auto">
                {plan.split.textNodes.map((n, i) => renderNode(n, `text-${i}`))}
              </div>
              <SplitDivider containerRef={splitRef} value={splitAt} onChange={setSplitAt} />
              <div className="flex min-w-0 flex-col gap-0.5">
                {plan.split.questionNodes.map((n, i) => renderNode(n, `question-${i}`))}
              </div>
            </div>
          ) : (
            config.tree && renderNode(config.tree, 'root')
          )}
        </CardContent>
      </Card>

      {showPanel && (
        <Card className="shadow-lg">
          <CardHeader className="p-3 pb-0">
            <CardTitle className="text-base">Regions</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <RegionPanel />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

const SPLIT_DEFAULT = 0.5;
const SPLIT_MIN = 0.2;
const SPLIT_MAX = 0.8;
const clampSplit = (f: number) => Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, f));

/** The bar between the text and the questions (wide screens only). Drag it to
 *  resize the columns, double-click to even them out, or focus it and use the
 *  left/right arrows. */
function SplitDivider({
  containerRef,
  value,
  onChange,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  value: number;
  onChange: (f: number) => void;
}) {
  const [dragging, setDragging] = useState(false);

  const fractionAt = (clientX: number) => {
    const box = containerRef.current?.getBoundingClientRect();
    if (!box || box.width === 0) return value;
    return clampSplit((clientX - box.left) / box.width);
  };

  // While dragging, keep the resize cursor and stop the drag from selecting text.
  useEffect(() => {
    if (!dragging) return;
    const { cursor, userSelect } = document.body.style;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      document.body.style.cursor = cursor;
      document.body.style.userSelect = userSelect;
    };
  }, [dragging]);

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the text and question columns"
      aria-valuemin={SPLIT_MIN * 100}
      aria-valuemax={SPLIT_MAX * 100}
      aria-valuenow={Math.round(value * 100)}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      className="group relative hidden cursor-col-resize touch-none select-none outline-none xl:block"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (dragging) onChange(fractionAt(e.clientX));
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onLostPointerCapture={() => setDragging(false)}
      onDoubleClick={() => onChange(SPLIT_DEFAULT)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowLeft' ? -0.02 : e.key === 'ArrowRight' ? 0.02 : 0;
        if (!step) return;
        // Handled here, so the page's arrow keys don't also change the case.
        e.preventDefault();
        onChange(clampSplit(value + step));
      }}
    >
      <div
        className={cn(
          'absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors',
          'group-hover:w-0.5 group-hover:bg-primary/60 group-focus-visible:w-0.5 group-focus-visible:bg-primary',
          dragging && 'w-0.5 bg-primary',
        )}
      />
    </div>
  );
}
