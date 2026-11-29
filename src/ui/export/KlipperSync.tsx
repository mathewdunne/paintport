import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { MixSlot } from "@/core";
import { strings } from "@/strings";
import { fetchLaneSpools, loadPrinterHost, moonrakerBase, savePrinterHost, type SyncResult } from "./moonraker";

/** The message for a failed sync. */
function failureText(result: Exclude<SyncResult, { ok: true }>): string {
  switch (result.reason) {
    case "address": return strings.export.klipperAddress;
    case "noLaneData": return strings.export.klipperNoLanes;
    case "http": return strings.export.klipperHttp(result.status ?? 0);
    case "unreachable": return strings.export.klipperUnreachable(globalThis.location?.origin ?? "this page's address");
  }
}

interface KlipperSyncProps {
  onSynced: (lanes: MixSlot[], host: string) => void;
  /** A status line for the spool section (syncing, or why it failed). */
  onStatus: (text: string) => void;
}

/** "Sync from Klipper": asks for the printer address the first time, then syncs with one click. */
export function KlipperSync({ onSynced, onStatus }: KlipperSyncProps) {
  const [host, setHost] = useState(loadPrinterHost);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const sync = async (address: string) => {
    setBusy(true);
    onStatus(strings.export.klipperSyncing);
    const result = await fetchLaneSpools(address);
    setBusy(false);
    if (result.ok) onSynced(result.spools, address);
    else onStatus(failureText(result));
  };

  const button = (
    <Button
      variant="outline"
      size="xs"
      disabled={busy}
      onClick={() => {
        // The Settings menu may have changed the address since this mounted.
        const saved = loadPrinterHost();
        setHost(saved);
        if (saved) void sync(saved);
        else setAsking(true);
      }}
    >
      {strings.export.klipperSync}
    </Button>
  );

  return (
    <>
      {host ? (
        <Tooltip>
          <TooltipTrigger asChild>{button}</TooltipTrigger>
          <TooltipContent side="bottom">{strings.export.klipperSyncTip(host)}</TooltipContent>
        </Tooltip>
      ) : button}
      <KlipperAddressDialog
        open={asking}
        submitLabel={strings.export.klipperSaveAndSync}
        onCancel={() => setAsking(false)}
        onSubmit={(address) => {
          setAsking(false);
          setHost(address);
          void sync(address);
        }}
      />
    </>
  );
}

interface KlipperAddressDialogProps {
  open: boolean;
  submitLabel: string;
  onCancel: () => void;
  /** Called with the address after it was saved. */
  onSubmit: (host: string) => void;
}

/** Asks for the Klipper printer's address and saves it. Used on the first sync and from the Settings menu. */
export function KlipperAddressDialog({ open, submitLabel, onCancel, onSubmit }: KlipperAddressDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="sm:max-w-sm">{open && <AddressForm submitLabel={submitLabel} onCancel={onCancel} onSubmit={onSubmit} />}</DialogContent>
    </Dialog>
  );
}

function AddressForm({ submitLabel, onCancel, onSubmit }: Omit<KlipperAddressDialogProps, "open">) {
  const [text, setText] = useState(loadPrinterHost);
  const valid = moonrakerBase(text) !== null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const host = text.trim();
    savePrinterHost(host);
    onSubmit(host);
  };
  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{strings.export.klipperTitle}</DialogTitle>
        <DialogDescription>{strings.export.klipperHint}</DialogDescription>
      </DialogHeader>
      <label className="grid gap-1.5 text-sm font-medium">
        {strings.export.klipperHost}
        <Input
          autoFocus
          value={text}
          placeholder={strings.export.klipperHostPlaceholder}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>{strings.export.klipperCancel}</Button>
        <Button type="submit" disabled={!valid}>{submitLabel}</Button>
      </DialogFooter>
    </form>
  );
}
