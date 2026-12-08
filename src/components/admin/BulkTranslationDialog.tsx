import { Languages, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TranslationCleanupFields } from "./TranslationCleanupFields";
import { ENGINE_LABELS, type TranslationEngine } from "@/lib/translator";
import type { TranslationCleanup, TranslationScope } from "@/lib/translation-job";

export interface BulkTranslationOptions { scope: TranslationScope; from: string; to: string; selectedIds: string[]; overwrite: boolean; stopOnError: boolean }
export function BulkTranslationDialog(props: {
  open: boolean; onOpenChange: (open: boolean) => void; options: BulkTranslationOptions;
  onOptionsChange: (options: BulkTranslationOptions) => void; engine: TranslationEngine;
  onEngineChange: (engine: TranslationEngine) => void; cleanup: TranslationCleanup;
  onCleanupChange: (cleanup: TranslationCleanup) => void; matched: number; targets: number;
  skipped: number; empty: number; error: string | null; loading: boolean; onStart: () => void; onSettings: () => void;
}) {
  const { options } = props;
  return <Dialog open={props.open} onOpenChange={props.onOpenChange}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>Bulk Translate Chapters</DialogTitle><DialogDescription>Choose chapters for this novel.</DialogDescription></DialogHeader>
      <Label htmlFor="translation-scope">Chapters</Label>
      <Select value={options.scope} onValueChange={scope => props.onOptionsChange({ ...options, scope: scope as TranslationScope })}>
        <SelectTrigger id="translation-scope"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="range">Chapter range</SelectItem><SelectItem value="all">All chapters</SelectItem><SelectItem value="selected">Selected chapters ({options.selectedIds.length})</SelectItem></SelectContent>
      </Select>
      {options.scope === "range" && <div className="grid grid-cols-2 gap-3">
        <div><Label htmlFor="translation-from">From chapter</Label><Input id="translation-from" type="number" min="0" step="any" value={options.from} onChange={e => props.onOptionsChange({ ...options, from: e.target.value })} /></div>
        <div><Label htmlFor="translation-to">To chapter</Label><Input id="translation-to" type="number" min="0" step="any" value={options.to} onChange={e => props.onOptionsChange({ ...options, to: e.target.value })} /></div>
      </div>}
      <Label htmlFor="translation-existing">Already translated chapters</Label>
      <Select value={options.overwrite ? "overwrite" : "skip"} onValueChange={value => props.onOptionsChange({ ...options, overwrite: value === "overwrite" })}>
        <SelectTrigger id="translation-existing"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="skip">Skip already translated</SelectItem><SelectItem value="overwrite">Re-translate and replace existing translations</SelectItem></SelectContent>
      </Select>
      <div className="flex items-end gap-2"><div className="min-w-0 flex-1"><Label htmlFor="translation-engine">Translation engine</Label>
        <Select value={props.engine} onValueChange={value => props.onEngineChange(value as TranslationEngine)}><SelectTrigger id="translation-engine"><SelectValue /></SelectTrigger><SelectContent>{(Object.keys(ENGINE_LABELS) as TranslationEngine[]).map(engine => <SelectItem key={engine} value={engine}>{ENGINE_LABELS[engine]}</SelectItem>)}</SelectContent></Select>
      </div><Button variant="outline" size="icon" title="Translation settings" onClick={props.onSettings}><Settings2 className="h-4 w-4" /></Button></div>
      <TranslationCleanupFields value={props.cleanup} onChange={props.onCleanupChange} />
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={options.stopOnError} onCheckedChange={value => props.onOptionsChange({ ...options, stopOnError: value === true })} />Stop after a chapter fails</label>
      {props.error ? <p role="alert" className="text-sm text-destructive">{props.error}</p> : <div role="status" className="border-y border-border py-3 text-sm"><strong>{props.targets} chapters in scope</strong> · {props.matched} matching metadata rows<br /><span className="text-muted-foreground">Saved translations and empty originals are checked as each chapter is processed.</span></div>}
      {options.overwrite && <p className="text-sm text-destructive">Existing translations in this scope will be replaced.</p>}
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => props.onOpenChange(false)}>Cancel</Button><Button disabled={props.loading || Boolean(props.error) || !props.targets} onClick={props.onStart}><Languages className="mr-2 h-4 w-4" />Start Translation</Button></div>
    </DialogContent>
  </Dialog>;
}