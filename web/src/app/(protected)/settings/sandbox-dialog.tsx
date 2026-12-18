"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { SANDBOX_PROVIDER_ICONS } from "@/lib/sandbox-providers";
import {
  Dialog,
  DialogButton,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { ImageUpload } from "@/components/ui/image-upload";
import * as sandboxesApi from "@/lib/api/resources/sandboxes";
import { getApiErrorMessage } from "@/lib/api/errors";
import type {
  Sandbox,
  SandboxProviderType,
  SandboxSecretHint,
} from "@/types/sandboxes";

interface ProviderOption {
  id: SandboxProviderType;
  label: string;
  icon: string;
  secretLabelKey: "apiKey" | "gatewaySecret";
  secretRequired: boolean;
  urlLabelKey: "domain" | "gatewayUrl" | "apiUrl";
  urlPlaceholder: string;
  defaultUrl?: string;
}

// An array with a find-based accessor (not a keyed record): static analysis
// flags identifier-keyed object access as an injection sink.
const PROVIDER_OPTIONS: ProviderOption[] = [
  {
    id: "opensandbox",
    label: "OpenSandbox",
    icon: SANDBOX_PROVIDER_ICONS.opensandbox,
    secretLabelKey: "apiKey",
    secretRequired: false,
    urlLabelKey: "domain",
    urlPlaceholder: "sandbox.example.com",
  },
  {
    id: "cloudrun",
    label: "Cloud Run",
    icon: SANDBOX_PROVIDER_ICONS.cloudrun,
    secretLabelKey: "gatewaySecret",
    secretRequired: true,
    urlLabelKey: "gatewayUrl",
    urlPlaceholder: "https://sandbox-gateway-xxxx.run.app",
  },
  {
    id: "daytona",
    label: "Daytona",
    icon: SANDBOX_PROVIDER_ICONS.daytona,
    secretLabelKey: "apiKey",
    secretRequired: true,
    urlLabelKey: "apiUrl",
    urlPlaceholder: "https://app.daytona.io/api",
    defaultUrl: "https://app.daytona.io/api",
  },
];

const specFor = (provider: SandboxProviderType): ProviderOption =>
  PROVIDER_OPTIONS.find((option) => option.id === provider) ??
  PROVIDER_OPTIONS[0];

interface SandboxFormState {
  provider: SandboxProviderType;
  name: string;
  description: string;
  url: string;
  secret: string;
  defaultPackages: string;
  timeout: string;
  // opensandbox
  defaultImage: string;
  volumeMounts: string;
  useServerProxy: boolean;
  dockerAccess: boolean;
  // cloudrun
  gcsBucket: string;
  snapshotPrefix: string;
  allowEgress: boolean;
  // daytona
  target: string;
  snapshot: string;
  autoStopInterval: string;
}

const DEFAULT_SANDBOX_IMAGE = "ghcr.io/jr-k/harnesst-sandbox:latest";

type ConnectionTestStatus = "idle" | "testing" | "success" | "error";

const defaultForm = (): SandboxFormState => ({
  provider: "opensandbox",
  name: "",
  description: "",
  url: "",
  secret: "",
  defaultPackages: "",
  timeout: "1800",
  defaultImage: DEFAULT_SANDBOX_IMAGE,
  volumeMounts: "",
  useServerProxy: true,
  dockerAccess: false,
  gcsBucket: "",
  snapshotPrefix: "sandbox-snapshots/",
  allowEgress: false,
  target: "us",
  snapshot: "",
  autoStopInterval: "15",
});

const str = (value: unknown, fallback: string): string =>
  typeof value === "string" ? value : fallback;

const num = (value: unknown, fallback: string): string =>
  typeof value === "number" ? String(value) : fallback;

const list = (value: unknown): string =>
  Array.isArray(value) ? value.join(", ") : "";

const bool = (value: unknown, fallback: boolean): boolean =>
  typeof value === "boolean" ? value : fallback;

const fromSandbox = (sandbox: Sandbox): SandboxFormState => {
  const base = defaultForm();
  const config = sandbox.config;
  return {
    ...base,
    provider: sandbox.provider,
    name: sandbox.name,
    description: sandbox.description ?? "",
    url: sandbox.url,
    defaultPackages: list(config.defaultPackages),
    timeout: num(config.timeout, base.timeout),
    defaultImage: str(config.defaultImage, base.defaultImage),
    volumeMounts: list(config.volumeMounts),
    useServerProxy: bool(config.useServerProxy, base.useServerProxy),
    dockerAccess: bool(config.dockerAccess, base.dockerAccess),
    gcsBucket: str(config.gcsBucket, ""),
    snapshotPrefix: str(config.snapshotPrefix, base.snapshotPrefix),
    allowEgress: bool(config.allowEgress, base.allowEgress),
    target: str(config.target, base.target),
    snapshot: str(config.snapshot, ""),
    autoStopInterval: num(config.autoStopInterval, base.autoStopInterval),
  };
};

const splitList = (value: string): string[] =>
  value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

const buildConfig = (form: SandboxFormState): Record<string, unknown> => {
  const base = {
    defaultPackages: splitList(form.defaultPackages),
    timeout: Number(form.timeout) || 1800,
  };
  if (form.provider === "opensandbox") {
    return {
      ...base,
      defaultImage: form.defaultImage.trim() || DEFAULT_SANDBOX_IMAGE,
      volumeMounts: splitList(form.volumeMounts),
      useServerProxy: form.useServerProxy,
      dockerAccess: form.dockerAccess,
    };
  }
  if (form.provider === "cloudrun") {
    return {
      ...base,
      gcsBucket: form.gcsBucket.trim() || null,
      snapshotPrefix: form.snapshotPrefix.trim() || "sandbox-snapshots/",
      allowEgress: form.allowEgress,
    };
  }
  return {
    ...base,
    target: form.target.trim() || "us",
    snapshot: form.snapshot.trim() || null,
    autoStopInterval: Number(form.autoStopInterval) || 15,
  };
};

const inputClass =
  "w-full rounded-lg border border-input bg-card px-3 py-[9px] text-[13.5px] font-medium text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-meta dark:placeholder:text-panel-dim focus:border-foreground/40 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.05)]";

function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-[7px]">
      <label
        htmlFor={id}
        className="text-[13px] font-semibold text-ink dark:text-panel-button"
      >
        {label}
      </label>
      {children}
    </div>
  );
}

function SwitchRow({
  label,
  hint,
  checked,
  onCheckedChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-ink dark:text-panel-button">
          {label}
        </span>
        {hint && (
          <span className="mt-0.5 block text-[12px] leading-[17px] text-meta">
            {hint}
          </span>
        )}
      </span>
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        className="cursor-pointer data-[state=checked]:bg-foreground"
      />
    </div>
  );
}

interface SandboxDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = create mode; a sandbox = edit mode (provider locked). */
  sandbox: Sandbox | null;
  onSaved: (sandbox: Sandbox) => void;
}

export default function SandboxDialog({
  open,
  onOpenChange,
  sandbox,
  onSaved,
}: SandboxDialogProps) {
  const t = useTranslations("settings.sandboxDialog");
  const tc = useTranslations("common");
  const [form, setForm] = useState<SandboxFormState>(defaultForm());
  const [secretHint, setSecretHint] = useState<SandboxSecretHint | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [testStatus, setTestStatus] = useState<ConnectionTestStatus>("idle");
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const isEdit = sandbox !== null;
  const spec = specFor(form.provider);

  const setField = <K extends keyof SandboxFormState>(
    key: K,
    value: SandboxFormState[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setTestStatus("idle");
    setTestMessage(null);
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    // The dialog intentionally mirrors the newly selected sandbox into an
    // editable local draft whenever it opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm(sandbox ? fromSandbox(sandbox) : defaultForm());
    setError(null);
    setTestStatus("idle");
    setTestMessage(null);
    setSecretHint(null);
    setImageFile(null);
    setRemoveImage(false);
    if (sandbox?.hasSecret) {
      sandboxesApi
        .getSandboxSecretHint(sandbox.id)
        .then((hint) => {
          if (active) setSecretHint(hint);
        })
        .catch(() => {
          // Hint is cosmetic — the placeholder falls back to a generic note.
        });
    }
    return () => {
      active = false;
    };
  }, [open, sandbox]);

  const handleProviderChange = (provider: SandboxProviderType) => {
    setTestStatus("idle");
    setTestMessage(null);
    setForm((prev) => {
      const previousDefault = specFor(prev.provider).defaultUrl;
      const nextDefault = specFor(provider).defaultUrl;
      const url =
        prev.url === "" || prev.url === previousDefault
          ? (nextDefault ?? "")
          : prev.url;
      return { ...prev, provider, url };
    });
  };

  const buildPayload = (): sandboxesApi.SandboxSave => ({
    name: form.name.trim(),
    description: form.description.trim() || null,
    url: form.url.trim(),
    config: buildConfig(form),
    ...(form.secret ? { secret: form.secret } : {}),
  });

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      const payload = buildPayload();
      let saved = isEdit
        ? await sandboxesApi.updateSandbox(sandbox.id, payload)
        : await sandboxesApi.createSandbox({
            ...payload,
            provider: form.provider,
          });
      try {
        if (imageFile) {
          const imageRevision = await sandboxesApi.uploadSandboxImage(
            saved.id,
            imageFile,
          );
          saved = { ...saved, imageRevision };
        } else if (removeImage && saved.imageRevision) {
          await sandboxesApi.deleteSandboxImage(saved.id);
          saved = { ...saved, imageRevision: null };
        }
      } catch {
        toast.warning(t("imageWarning", { name: saved.name }));
      }
      onSaved(saved);
      onOpenChange(false);
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, t("errors.generic")));
    } finally {
      setIsSaving(false);
    }
  };

  const handleTest = async () => {
    setTestStatus("testing");
    setTestMessage(null);
    const payload = buildPayload();
    try {
      const result = await sandboxesApi.testSandboxConnection({
        provider: form.provider,
        ...(sandbox ? { sandboxId: sandbox.id } : {}),
        url: payload.url,
        config: payload.config,
        ...(payload.secret ? { secret: payload.secret } : {}),
      });
      if (result.reachable) {
        setTestStatus("success");
        setTestMessage(t("test.success"));
      } else {
        setTestStatus("error");
        setTestMessage(result.error ?? t("test.unreachable"));
      }
    } catch (err: unknown) {
      setTestStatus("error");
      setTestMessage(getApiErrorMessage(err, t("test.failed")));
    }
  };

  const secretPlaceholder = isEdit
    ? sandbox.hasSecret
      ? secretHint?.last4
        ? t("secret.savedHint", { last4: secretHint.last4 })
        : t("secret.saved")
      : spec.secretRequired
        ? t("secret.required")
        : tc("optional")
    : spec.secretRequired
      ? t("secret.required")
      : tc("optional");

  const canTest =
    form.url.trim() !== "" &&
    (!spec.secretRequired ||
      form.secret.trim() !== "" ||
      (isEdit && sandbox.hasSecret));
  const canSubmit = form.name.trim() !== "" && canTest;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex flex-col overflow-y-hidden! sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("editTitle") : t("addTitle")}</DialogTitle>
          <DialogDescription>
            {isEdit ? t("editDescription") : t("addDescription")}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            void handleSubmit(e);
          }}
          className="flex min-h-0 flex-col gap-4"
        >
          {error && (
            <div className="rounded-[10px] bg-[#FBEFED] px-3.5 py-2.5 text-[13px] font-medium text-[#B04A3A] dark:bg-[#B04A3A]/10">
              {error}
            </div>
          )}

          <div className="min-h-0 overflow-y-auto pr-1 [scrollbar-width:thin]">
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-[7px]">
                <span className="text-[13px] font-semibold text-ink dark:text-panel-button">
                  {t("provider")}
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {PROVIDER_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      disabled={isEdit}
                      onClick={() => {
                        handleProviderChange(option.id);
                      }}
                      className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-[9px] text-[13px] font-semibold transition-colors disabled:cursor-default disabled:opacity-50 ${
                        form.provider === option.id
                          ? "border-foreground bg-hover text-foreground dark:text-foreground"
                          : "border-input text-subtle hover:border-border hover:text-foreground dark:text-panel-body"
                      }`}
                    >
                      <Image
                        unoptimized
                        width={14}
                        height={14}
                        src={option.icon}
                        alt=""
                        className="rounded-[2px] object-contain"
                      />
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <ImageUpload
                currentUrl={
                  sandbox?.imageRevision && !removeImage
                    ? sandboxesApi.sandboxImageUrl(
                        sandbox.id,
                        sandbox.imageRevision,
                      )
                    : spec.icon
                }
                file={imageFile}
                onFileChange={(file) => {
                  setImageFile(file);
                  if (file) setRemoveImage(false);
                }}
                onRemove={() => {
                  if (imageFile) {
                    setImageFile(null);
                    return;
                  }
                  if (sandbox?.imageRevision) {
                    setRemoveImage(true);
                  }
                }}
                label={t("icon")}
                disabled={isSaving}
                removable={Boolean(sandbox?.imageRevision) && !removeImage}
                className="rounded-[12px] border border-hairline bg-sidebar p-3 dark:border-white/5"
              />

              <Field id="sandbox-name" label={tc("name")}>
                <input
                  id="sandbox-name"
                  type="text"
                  value={form.name}
                  placeholder={t("namePlaceholder")}
                  required
                  onChange={(e) => {
                    setField("name", e.target.value);
                  }}
                  className={inputClass}
                />
              </Field>

              <Field id="sandbox-description" label={t("descriptionLabel")}>
                <input
                  id="sandbox-description"
                  type="text"
                  value={form.description}
                  placeholder={t("descriptionPlaceholder")}
                  onChange={(e) => {
                    setField("description", e.target.value);
                  }}
                  className={inputClass}
                />
              </Field>

              <Field
                id="sandbox-url"
                label={t(`urlLabels.${spec.urlLabelKey}`)}
              >
                <input
                  id="sandbox-url"
                  type="text"
                  value={form.url}
                  placeholder={spec.urlPlaceholder}
                  required
                  onChange={(e) => {
                    setField("url", e.target.value);
                  }}
                  className={inputClass}
                />
              </Field>

              <Field
                id="sandbox-secret"
                label={t(`secretLabels.${spec.secretLabelKey}`)}
              >
                <input
                  id="sandbox-secret"
                  type="password"
                  value={form.secret}
                  placeholder={secretPlaceholder}
                  autoComplete="new-password"
                  onChange={(e) => {
                    setField("secret", e.target.value);
                  }}
                  className={inputClass}
                />
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field
                  id="sandbox-packages"
                  label={t("fields.defaultPackages")}
                >
                  <input
                    id="sandbox-packages"
                    type="text"
                    value={form.defaultPackages}
                    placeholder="pandas, numpy"
                    onChange={(e) => {
                      setField("defaultPackages", e.target.value);
                    }}
                    className={inputClass}
                  />
                </Field>
                <Field id="sandbox-timeout" label={t("fields.timeout")}>
                  <input
                    id="sandbox-timeout"
                    type="number"
                    min={60}
                    value={form.timeout}
                    onChange={(e) => {
                      setField("timeout", e.target.value);
                    }}
                    className={inputClass}
                  />
                </Field>
              </div>

              {form.provider === "opensandbox" && (
                <>
                  <Field id="sandbox-image" label={t("fields.defaultImage")}>
                    <input
                      id="sandbox-image"
                      type="text"
                      value={form.defaultImage}
                      placeholder={DEFAULT_SANDBOX_IMAGE}
                      onChange={(e) => {
                        setField("defaultImage", e.target.value);
                      }}
                      className={inputClass}
                    />
                  </Field>
                  <Field id="sandbox-volumes" label={t("fields.volumeMounts")}>
                    <input
                      id="sandbox-volumes"
                      type="text"
                      value={form.volumeMounts}
                      placeholder="volume:/mnt/data, other:/mnt/other"
                      onChange={(e) => {
                        setField("volumeMounts", e.target.value);
                      }}
                      className={inputClass}
                    />
                  </Field>
                  <SwitchRow
                    label={t("fields.useServerProxy")}
                    checked={form.useServerProxy}
                    onCheckedChange={(checked) => {
                      setField("useServerProxy", checked);
                    }}
                  />
                  <SwitchRow
                    label={t("fields.dockerAccess")}
                    hint={t("fields.dockerAccessHint")}
                    checked={form.dockerAccess}
                    onCheckedChange={(checked) => {
                      setField("dockerAccess", checked);
                    }}
                  />
                </>
              )}

              {form.provider === "cloudrun" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <Field id="sandbox-bucket" label={t("fields.gcsBucket")}>
                      <input
                        id="sandbox-bucket"
                        type="text"
                        value={form.gcsBucket}
                        placeholder="my-snapshots-bucket"
                        onChange={(e) => {
                          setField("gcsBucket", e.target.value);
                        }}
                        className={inputClass}
                      />
                    </Field>
                    <Field
                      id="sandbox-prefix"
                      label={t("fields.snapshotPrefix")}
                    >
                      <input
                        id="sandbox-prefix"
                        type="text"
                        value={form.snapshotPrefix}
                        onChange={(e) => {
                          setField("snapshotPrefix", e.target.value);
                        }}
                        className={inputClass}
                      />
                    </Field>
                  </div>
                  <SwitchRow
                    label={t("fields.allowEgress")}
                    checked={form.allowEgress}
                    onCheckedChange={(checked) => {
                      setField("allowEgress", checked);
                    }}
                  />
                </>
              )}

              {form.provider === "daytona" && (
                <div className="grid grid-cols-3 gap-3">
                  <Field id="sandbox-target" label={t("fields.region")}>
                    <input
                      id="sandbox-target"
                      type="text"
                      value={form.target}
                      placeholder="us"
                      onChange={(e) => {
                        setField("target", e.target.value);
                      }}
                      className={inputClass}
                    />
                  </Field>
                  <Field id="sandbox-snapshot" label={t("fields.snapshot")}>
                    <input
                      id="sandbox-snapshot"
                      type="text"
                      value={form.snapshot}
                      onChange={(e) => {
                        setField("snapshot", e.target.value);
                      }}
                      className={inputClass}
                    />
                  </Field>
                  <Field id="sandbox-autostop" label={t("fields.autoStop")}>
                    <input
                      id="sandbox-autostop"
                      type="number"
                      min={0}
                      value={form.autoStopInterval}
                      onChange={(e) => {
                        setField("autoStopInterval", e.target.value);
                      }}
                      className={inputClass}
                    />
                  </Field>
                </div>
              )}
            </div>
          </div>

          {testMessage && (
            <div
              role="status"
              className={`rounded-[8px] px-3.5 py-2.5 text-[13px] font-medium ${
                testStatus === "success"
                  ? "bg-success-bg text-success dark:bg-emerald-950 dark:text-emerald-300"
                  : "bg-[#FBEFED] text-[#B04A3A] dark:bg-[#B04A3A]/10"
              }`}
            >
              {testMessage}
            </div>
          )}

          <DialogFooter>
            <DialogButton
              variant="outline"
              disabled={isSaving || testStatus === "testing" || !canTest}
              onClick={() => {
                void handleTest();
              }}
            >
              {testStatus === "testing" ? t("test.testing") : t("test.button")}
            </DialogButton>
            <DialogButton
              variant="outline"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {tc("cancel")}
            </DialogButton>
            <DialogButton
              type="submit"
              disabled={isSaving || testStatus === "testing" || !canSubmit}
            >
              {isSaving
                ? tc("saving")
                : isEdit
                  ? tc("saveChanges")
                  : t("addTitle")}
            </DialogButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
