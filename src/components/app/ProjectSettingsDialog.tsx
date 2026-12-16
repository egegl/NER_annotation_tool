"use client";

import { useEffect, useMemo, useState } from 'react';
import type { AnnotationResult, CaseData } from '@/types';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { AlertCircle, CheckCircle2, RotateCcw } from 'lucide-react';
import { parseLabelConfig } from '@/lib/labelConfig';
import { TEMPLATES } from '@/lib/configTemplates';
import defaultLabeling from '@/config/labeling.json';
import { Annotator } from './annotator';

const DEFAULT_XML = (defaultLabeling as { xml: string }).xml;

const SAMPLE_TEXT =
  'Acme Corp reported strong quarterly earnings on May 3, 2026. ' +
  'Customers praised the battery life but complained about the price.';

/** The project a save lands on, and who else depends on its config. */
export interface SaveTarget {
  id: number;
  fileName: string;
  /** Emails of the accounts on it, other than the admin's own. */
  otherAccounts: string[];
  /** How many of its cases have a saved answer from any account. */
  answeredCount: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentXml: string;
  /** Save the config. `confirmed` is true when the admin has agreed to replace
   * the config of a project in use. Resolves false when the save did not go
   * through, which keeps the dialog (and the draft) open. */
  onSave: (xml: string, confirmed: boolean) => Promise<boolean> | boolean;
  /** Where a save lands: the project on screen, or null when none is open and
   * the config is only kept for the next upload. */
  target?: SaveTarget | null;
  /** Current case used as the preview sample (falls back to placeholder text). */
  previewCase?: CaseData;
  /** When true (annotators), the config is view-only: no editing, templates or save. */
  readOnly?: boolean;
}

export function ProjectSettingsDialog({ open, onOpenChange, currentXml, onSave, target = null, previewCase, readOnly = false }: Props) {
  const [draft, setDraft] = useState(currentXml);
  const [previewResults, setPreviewResults] = useState<AnnotationResult[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // A project other accounts are on, or with saved answers, takes a new config
  // only after the admin has seen its name and those counts.
  const inUse = !!target && (target.otherAccounts.length > 0 || target.answeredCount > 0);

  // Reset the editor to the saved config each time the dialog opens.
  useEffect(() => {
    if (open) {
      setDraft(currentXml);
      setPreviewResults([]);
    }
  }, [open, currentXml]);

  const parsed = useMemo(() => parseLabelConfig(draft), [draft]);

  const sampleCase: CaseData = useMemo(
    () => ({
      ID: previewCase?.ID ?? 'preview',
      data: previewCase?.data ?? { text: SAMPLE_TEXT },
      results: previewResults,
    }),
    [previewCase, previewResults],
  );

  const loadTemplate = (xml: string) => {
    setDraft(xml);
    setPreviewResults([]);
  };

  const save = async (confirmed: boolean) => {
    if (!parsed.valid || saving) return;
    setSaving(true);
    try {
      const saved = await onSave(draft, confirmed);
      if (saved) onOpenChange(false);
    } finally {
      setSaving(false);
      setConfirmOpen(false);
    }
  };

  const handleSave = () => {
    if (inUse) setConfirmOpen(true);
    else void save(false);
  };

  return (
    <>
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>Labeling Setup</DialogTitle>
          <DialogDescription>
            {readOnly
              ? 'The shared annotation interface for this project (set by an admin).'
              : 'Define the annotation interface with a Label Studio-style XML configuration. This is shared with every annotator.'}
          </DialogDescription>
        </DialogHeader>

        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            {TEMPLATES.map((t) => (
              <Button
                key={t.id}
                variant="outline"
                size="sm"
                title={t.description}
                onClick={() => loadTemplate(t.xml)}
              >
                {t.name}
              </Button>
            ))}
          </div>
        )}

        <Tabs defaultValue="code" className="w-full">
          <TabsList>
            <TabsTrigger value="code">Code</TabsTrigger>
            <TabsTrigger value="preview" disabled={!parsed.valid}>
              Preview
            </TabsTrigger>
          </TabsList>

          <TabsContent value="code" className="space-y-3">
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              spellCheck={false}
              readOnly={readOnly}
              className="font-mono text-sm h-[320px]"
              aria-label="Labeling config XML"
            />
            {!readOnly && (
              <p className="text-xs text-muted-foreground">
                Add <code className="rounded bg-muted px-1 py-0.5">required=&quot;true&quot;</code> to a
                control (e.g. <code className="rounded bg-muted px-1 py-0.5">&lt;Choices&gt;</code>,{' '}
                <code className="rounded bg-muted px-1 py-0.5">&lt;Labels&gt;</code>) to make it
                mandatory. A case is marked annotated only once every required control is answered.
              </p>
            )}
            {parsed.valid ? (
              <p className="flex items-center gap-2 text-sm text-green-600">
                <CheckCircle2 className="h-4 w-4" /> Configuration is valid.
              </p>
            ) : (
              <div className="space-y-1">
                <p className="flex items-center gap-2 text-sm text-destructive">
                  <AlertCircle className="h-4 w-4" /> {parsed.errors.length} issue
                  {parsed.errors.length === 1 ? '' : 's'} to fix:
                </p>
                <ul className="list-disc list-inside text-sm text-destructive">
                  {parsed.errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}
          </TabsContent>

          <TabsContent value="preview">
            <div className="max-h-[360px] overflow-auto rounded-md border p-3 space-y-4">
              {parsed.valid ? (
                <Annotator
                  key={draft}
                  caseData={sampleCase}
                  config={parsed}
                  onChange={setPreviewResults}
                  previewMode
                />
              ) : (
                <p className="text-sm text-muted-foreground">Fix the configuration to preview it.</p>
              )}
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter className="flex sm:justify-between">
          {readOnly ? (
            <Button variant="outline" className="ml-auto" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => loadTemplate(DEFAULT_XML)}>
                <RotateCcw /> Reset to default
              </Button>
              <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2">
                <p className="min-w-0 text-right text-xs text-muted-foreground" data-testid="save-target">
                  {target ? (
                    <>
                      Saves to <strong className="break-all text-foreground">{target.fileName}</strong>{' '}
                      (project {target.id})
                      {inUse && (
                        <span className="text-amber-700 dark:text-amber-400">
                          {' '}· in use
                        </span>
                      )}
                    </>
                  ) : (
                    'No project is open. This setup is kept for your next upload.'
                  )}
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                    Cancel
                  </Button>
                  <Button onClick={handleSave} disabled={!parsed.valid || saving}>
                    {saving ? 'Saving…' : 'Save'}
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <AlertDialog open={confirmOpen} onOpenChange={(o) => { if (!o && !saving) setConfirmOpen(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-all">
            Replace the labeling setup of {target?.fileName}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Project {target?.id} is in use
            {target && target.otherAccounts.length > 0 &&
              `: ${plural(target.otherAccounts.length, 'other account is', 'other accounts are')} on it`}
            {target && target.answeredCount > 0 &&
              `${target.otherAccounts.length > 0 ? ', and' : ':'} ${plural(target.answeredCount, 'case has', 'cases have')} saved answers`}
            . Everyone on it gets the new setup the next time the project loads. Saved
            answers are not changed, so they may no longer match the questions.
          </AlertDialogDescription>
          {target && target.otherAccounts.length > 0 && (
            <div className="text-sm text-muted-foreground">
              <p>Accounts on it:</p>
              <ul className="mt-1 list-disc pl-5">
                {target.otherAccounts.map((email) => (
                  <li key={email} className="break-all">{email}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            If this setup is meant for another project, cancel and open that project first.
          </p>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => { e.preventDefault(); void save(true); }}
            disabled={saving}
          >
            {saving ? 'Saving…' : 'Replace setup'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
