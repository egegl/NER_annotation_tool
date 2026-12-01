"use client";

import { useCallback, useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { FolderOpen, Trash2 } from 'lucide-react';
import { api } from '@/lib/basePath';
import { readJson } from '@/lib/http';
import { useToast } from '@/hooks/use-toast';

interface ProjectItem {
  id: number;
  fileName: string;
  createdAt: string;
  createdBy: string | null;
  assignedCount: number;
  assignedEmails: string[];
  taskCount: number;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The project on screen, flagged in the list. */
  currentProjectId: number | null;
  /** The project the admin's own account is on (differs from the one on screen
   * in Reviewer Mode). Deleting it leaves the admin on no project. */
  ownProjectId: number | null;
  /** Called after a successful delete with the deleted id, so the parent can
   * refresh and leave a project that no longer exists. */
  onDeleted?: (projectId: number) => void;
  /** Open a project (make it the admin's current one). The dialog closes first. */
  onOpenProject?: (projectId: number) => void;
}

/**
 * Admin-only project management. Lists the admin's projects, opens any of them
 * as the admin's current project, and deletes them. Accounts on a deleted
 * project are left on no project; the confirmation names them.
 */
export function ManageProjectsDialog({ open, onOpenChange, currentProjectId, ownProjectId, onDeleted, onOpenProject }: Props) {
  const { toast } = useToast();
  const [projects, setProjects] = useState<ProjectItem[] | null>(null);
  const [listError, setListError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<ProjectItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadProjects = useCallback(async () => {
    setListError('');
    try {
      const res = await fetch(api('/api/admin/projects'));
      const result = await readJson(res);
      setProjects(result.projects as ProjectItem[]);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Could not load projects.');
    }
  }, []);

  useEffect(() => {
    if (open) loadProjects();
  }, [open, loadProjects]);

  const handleDelete = async () => {
    if (!pendingDelete) return;
    setIsDeleting(true);
    try {
      const res = await fetch(api('/api/admin/projects'), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: pendingDelete.id }),
      });
      const result = await readJson(res);
      toast({ title: 'Project deleted', description: `${pendingDelete.fileName} and its annotations were removed.` });
      setPendingDelete(null);
      await loadProjects();
      onDeleted?.(pendingDelete.id);
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Projects</DialogTitle>
            <DialogDescription>
              The projects you uploaded (other admins&apos; projects are not shown). Open
              one to work on it; your annotations on the others are kept. Deleting a
              project permanently removes its cases and annotations, and the accounts on
              it are left without a project until you assign them one in Access Settings.
            </DialogDescription>
          </DialogHeader>

          {listError && <p className="text-sm text-destructive">{listError}</p>}

          {projects && projects.length > 0 && (
            <div className="max-h-[420px] overflow-auto rounded-md border">
              {/* Fixed layout: the action columns keep their width and a long
                  file name truncates instead of pushing them out of view. */}
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead>File</TableHead>
                    <TableHead className="w-20 text-right">Cases</TableHead>
                    <TableHead className="w-24 text-right">Accounts</TableHead>
                    {onOpenProject && <TableHead className="w-28 text-right">Open</TableHead>}
                    <TableHead className="w-16 text-right">Delete</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {projects.map((p) => {
                    const isCurrent = p.id === currentProjectId;
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="font-medium">
                          <div className="truncate" title={p.fileName}>
                            {p.fileName}
                            {isCurrent && !onOpenProject && (
                              <span className="ml-2 text-xs text-muted-foreground">(your project)</span>
                            )}
                          </div>
                          {p.createdBy && (
                            <div className="truncate text-xs text-muted-foreground">by {p.createdBy}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{p.taskCount}</TableCell>
                        <TableCell className="text-right tabular-nums">{p.assignedCount}</TableCell>
                        {onOpenProject && (
                          <TableCell className="text-right">
                            <Button
                              variant={isCurrent ? 'ghost' : 'outline'}
                              size="sm"
                              disabled={isCurrent}
                              title={isCurrent ? 'This project is open now.' : `Open ${p.fileName}`}
                              onClick={() => {
                                onOpenChange(false);
                                onOpenProject(p.id);
                              }}
                            >
                              {!isCurrent && <FolderOpen />}
                              {isCurrent ? 'Current' : 'Open'}
                            </Button>
                          </TableCell>
                        )}
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-muted-foreground hover:text-destructive"
                            title={`Delete ${p.fileName}`}
                            onClick={() => setPendingDelete(p)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {projects && projects.length === 0 && (
            <p className="text-sm text-muted-foreground">No projects uploaded yet.</p>
          )}
          {!projects && !listError && (
            <p className="text-sm text-muted-foreground">Loading projects…</p>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => { if (!o) setPendingDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {pendingDelete?.fileName}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes its {pendingDelete?.taskCount} case
              {pendingDelete?.taskCount === 1 ? '' : 's'} and every annotation on them.
              This cannot be undone.
            </AlertDialogDescription>
            {pendingDelete && pendingDelete.assignedEmails.length > 0 && (
              <div className="text-sm text-muted-foreground">
                <p>These accounts are on it and will be left without a project:</p>
                <ul className="mt-1 list-disc pl-5">
                  {pendingDelete.assignedEmails.map((email) => (
                    <li key={email} className="break-all">{email}</li>
                  ))}
                </ul>
                {pendingDelete.id === ownProjectId && (
                  <p className="mt-2">
                    Your own account is one of them. Afterwards, open or upload another
                    project to keep working.
                  </p>
                )}
              </div>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); void handleDelete(); }}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? 'Deleting…' : 'Delete project'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
