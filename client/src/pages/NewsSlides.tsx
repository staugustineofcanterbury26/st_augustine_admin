import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Newspaper,
  Pencil,
  Plus,
  Settings2,
  Trash2,
} from "lucide-react";
import AdminLayout from "@/components/AdminLayout";
import LinkTargetSelect from "@/components/LinkTargetSelect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  eventsApi,
  NEWS_LIMITS,
  newsSlidesApi,
  type Event,
  type NewsCategory,
  type NewsSlide,
  type NewsSlideInput,
} from "@/lib/api";
import { cn } from "@/lib/utils";

const CATEGORY_LABEL: Record<NewsCategory, string> = {
  news: "News",
  event: "Event",
  announcement: "Announcement",
};

const CATEGORY_STYLE: Record<NewsCategory, { bar: string; badge: string }> = {
  news: { bar: "bg-orange-500", badge: "bg-orange-50 text-orange-700 ring-orange-200" },
  event: { bar: "bg-sky-500", badge: "bg-sky-50 text-sky-700 ring-sky-200" },
  announcement: { bar: "bg-violet-500", badge: "bg-violet-50 text-violet-700 ring-violet-200" },
};

const EMPTY_DRAFT: NewsSlideInput = {
  title: "",
  body: "",
  category: "news",
  ctaLabel: "",
  ctaUrl: "",
  displayDate: "",
  eventId: null,
  publishAt: null,
  expireAt: null,
  isActive: true,
};

const NO_EVENT = "none";

function localToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(value: string): string | null {
  return value ? new Date(value).toISOString() : null;
}

type SlideStatus = { label: string; variant: "success" | "warning" | "outline" | "secondary" };

function slideStatus(slide: NewsSlide, now = new Date()): SlideStatus {
  if (!slide.isActive) return { label: "Hidden", variant: "secondary" };
  if (!slide.title.trim() && !slide.body.trim() && !slide.event) return { label: "Empty", variant: "warning" };
  if (slide.publishAt && new Date(slide.publishAt) > now) return { label: "Scheduled", variant: "outline" };
  if (slide.expireAt && new Date(slide.expireAt) <= now) return { label: "Expired", variant: "secondary" };
  if (slide.event) {
    if (!slide.event.isPublished) return { label: "Event unpublished", variant: "warning" };
    const m = (slide.event.endDate || slide.event.date).match(/^\d{4}-\d{2}-\d{2}/);
    if (!slide.expireAt && !slide.event.isRecurring && m && m[0] < localToday()) {
      return { label: "Event ended", variant: "secondary" };
    }
  }
  return { label: "Live", variant: "success" };
}

function needsTrimming(slide: NewsSlide): boolean {
  return slide.body.length > NEWS_LIMITS.body || slide.title.length > NEWS_LIMITS.title;
}

function CharCounter({ value, max }: { value: string; max: number }) {
  return (
    <span className={cn("text-xs tabular-nums", value.length > max ? "font-semibold text-destructive" : "text-muted-foreground")}>
      {value.length}/{max}
    </span>
  );
}

function SlidePreview({ draft, event }: { draft: NewsSlideInput; event: Event | null }) {
  const style = CATEGORY_STYLE[draft.category];
  const title = draft.title.trim() || event?.title || "";
  const body = draft.body.trim() || event?.description.slice(0, NEWS_LIMITS.body) || "";
  const dateLine = draft.displayDate.trim() || (event ? [event.date, event.time].filter(Boolean).join(" · ") : "");
  const hasCta = draft.ctaLabel.trim() && draft.ctaUrl.trim();
  return (
    <div className="relative overflow-hidden rounded-2xl border border-orange-100 bg-white p-5 pl-7 shadow-sm">
      <span className={cn("absolute inset-y-0 left-0 w-1.5", style.bar)} aria-hidden="true" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={cn("rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ring-1 ring-inset", style.badge)}>
          {CATEGORY_LABEL[draft.category]}
        </span>
        {dateLine && <span className="text-sm font-medium text-gray-500">{dateLine}</span>}
      </div>
      {title && <h3 className="mt-3 line-clamp-2 font-playfair text-xl font-bold text-gray-900">{title}</h3>}
      {body && <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-gray-700">{body}</p>}
      {!title && !body && <p className="mt-3 text-sm italic text-gray-400">Nothing to show yet. Add a title or some text.</p>}
      {hasCta && (
        <div className="mt-4 flex justify-end">
          <span className="rounded-lg bg-orange-500 px-4 py-1.5 text-sm font-medium text-white">{draft.ctaLabel}</span>
        </div>
      )}
    </div>
  );
}

function validateDraft(d: NewsSlideInput, event: Event | null): string | null {
  if (!d.title.trim() && !d.body.trim() && !event) return "Add a title, some text, or pick an event to show.";
  if (d.title.length > NEWS_LIMITS.title) return `Title must be ${NEWS_LIMITS.title} characters or fewer.`;
  if (d.body.length > NEWS_LIMITS.body) return `Text must be ${NEWS_LIMITS.body} characters or fewer.`;
  if (d.ctaLabel.length > NEWS_LIMITS.ctaLabel) return `Button label must be ${NEWS_LIMITS.ctaLabel} characters or fewer.`;
  if (Boolean(d.ctaLabel.trim()) !== Boolean(d.ctaUrl.trim())) return "A button needs both a label and a link.";
  if (d.publishAt && d.expireAt && new Date(d.expireAt) <= new Date(d.publishAt)) {
    return "The hide date must be after the show date.";
  }
  return null;
}

interface EditorProps {
  slide: NewsSlide | null;
  events: Event[];
  saving: boolean;
  onSave: (draft: NewsSlideInput) => void;
  onClose: () => void;
}

function SlideEditor({ slide, events, saving, onSave, onClose }: EditorProps) {
  const [draft, setDraft] = useState<NewsSlideInput>(() =>
    slide
      ? {
          title: slide.title,
          body: slide.body,
          category: slide.category,
          ctaLabel: slide.ctaLabel,
          ctaUrl: slide.ctaUrl,
          displayDate: slide.displayDate,
          eventId: slide.eventId,
          publishAt: slide.publishAt,
          expireAt: slide.expireAt,
          isActive: slide.isActive,
        }
      : EMPTY_DRAFT
  );
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof NewsSlideInput>(key: K, value: NewsSlideInput[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const selectableEvents = events.filter((e) => e.isPublished || e.id === draft.eventId);
  const event = events.find((e) => e.id === draft.eventId) ?? slide?.event ?? null;

  const submit = () => {
    const problem = validateDraft(draft, draft.eventId ? event : null);
    setError(problem);
    if (!problem) onSave(draft);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{slide ? "Edit slide" : "New slide"}</DialogTitle>
          <DialogDescription>
            Every field is optional. Short and clear works best, and the preview shows how visitors will see it.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <SlidePreview draft={draft} event={draft.eventId ? event : null} />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={draft.category} onValueChange={(v) => set("category", v as NewsCategory)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CATEGORY_LABEL) as NewsCategory[]).map((c) => (
                    <SelectItem key={c} value={c}>
                      {CATEGORY_LABEL[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Pin an event (optional)</Label>
              <Select
                value={draft.eventId ? String(draft.eventId) : NO_EVENT}
                onValueChange={(v) => {
                  const id = v === NO_EVENT ? null : Number(v);
                  setDraft((d) => ({ ...d, eventId: id, category: id ? "event" : d.category }));
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_EVENT}>No event</SelectItem>
                  {selectableEvents.map((e) => (
                    <SelectItem key={e.id} value={String(e.id)}>
                      {e.title} ({e.date})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {draft.eventId && (
            <p className="-mt-2 text-xs text-muted-foreground">
              Anything you leave blank below is filled in from the event. The slide disappears by itself once the event is over.
            </p>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="slide-title">Title</Label>
              <CharCounter value={draft.title} max={NEWS_LIMITS.title} />
            </div>
            <Input id="slide-title" value={draft.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. New Sunday Evening Mass Time" />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="slide-body">Text</Label>
              <CharCounter value={draft.body} max={NEWS_LIMITS.body} />
            </div>
            <Textarea
              id="slide-body"
              rows={4}
              value={draft.body}
              onChange={(e) => set("body", e.target.value)}
              placeholder="A sentence or two. You can point people elsewhere, e.g. “See this week's bulletin for details.”"
            />
            <p className="text-xs text-muted-foreground">Plain text only. Press Enter to start a new line.</p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="slide-date">Date shown on the slide</Label>
              <CharCounter value={draft.displayDate} max={NEWS_LIMITS.displayDate} />
            </div>
            <Input id="slide-date" value={draft.displayDate} onChange={(e) => set("displayDate", e.target.value)} placeholder="e.g. Jan 5 – Jan 31" />
          </div>

          <div className="space-y-3 rounded-lg border p-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Button (optional)</p>
              {(draft.ctaLabel || draft.ctaUrl) && (
                <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setDraft((d) => ({ ...d, ctaLabel: "", ctaUrl: "" }))}>
                  Remove button
                </Button>
              )}
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Button label</Label>
                <CharCounter value={draft.ctaLabel} max={NEWS_LIMITS.ctaLabel} />
              </div>
              <Input value={draft.ctaLabel} onChange={(e) => set("ctaLabel", e.target.value)} placeholder="e.g. View Bulletin" className="h-8 text-sm" />
            </div>
            <LinkTargetSelect value={draft.ctaUrl} onChange={(v) => set("ctaUrl", v)} label="Where the button goes" />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="slide-publish">Start showing on (optional)</Label>
              <Input id="slide-publish" type="datetime-local" value={toLocalInput(draft.publishAt)} onChange={(e) => set("publishAt", fromLocalInput(e.target.value))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="slide-expire">Stop showing on (optional)</Label>
              <Input id="slide-expire" type="datetime-local" value={toLocalInput(draft.expireAt)} onChange={(e) => set("expireAt", fromLocalInput(e.target.value))} />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Switch id="slide-active" checked={draft.isActive} onCheckedChange={(v) => set("isActive", v)} />
            <Label htmlFor="slide-active">Show this slide on the website</Label>
          </div>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={saving}>
            {saving ? "Saving…" : "Save slide"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function NewsSlides() {
  const [slides, setSlides] = useState<NewsSlide[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<NewsSlide | "new" | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<NewsSlide | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const [slideRes, eventRes] = await Promise.all([newsSlidesApi.getAll(), eventsApi.getAll()]);
      setSlides(slideRes.data);
      setEvents(eventRes.data);
    } catch {
      toast.error("Failed to load slides");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const trimCount = useMemo(() => slides.filter(needsTrimming).length, [slides]);

  const save = async (draft: NewsSlideInput) => {
    setSaving(true);
    try {
      if (editing && editing !== "new") {
        await newsSlidesApi.update(editing.id, draft);
        toast.success("Slide updated");
      } else {
        await newsSlidesApi.create(draft);
        toast.success("Slide added");
      }
      setEditing(null);
      await load();
    } catch {
      toast.error("Could not save the slide. Please check the fields and try again.");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (slide: NewsSlide) => {
    const { id: _id, sortOrder: _s, event: _e, ...input } = slide;
    try {
      await newsSlidesApi.update(slide.id, { ...input, isActive: !slide.isActive });
      await load();
    } catch {
      toast.error("Could not update the slide");
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await newsSlidesApi.delete(deleting.id);
      toast.success("Slide deleted");
      setDeleting(null);
      await load();
    } catch {
      toast.error("Could not delete the slide");
    }
  };

  const persistOrder = async (next: NewsSlide[]) => {
    const previous = slides;
    setSlides(next);
    try {
      await newsSlidesApi.reorder(next.map((s) => s.id));
    } catch {
      setSlides(previous);
      toast.error("Could not save the new order");
    }
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= slides.length || from === to) return;
    const next = [...slides];
    next.splice(to, 0, next.splice(from, 1)[0]);
    void persistOrder(next);
  };

  const onDrop = (targetId: number) => {
    if (dragId === null || dragId === targetId) return;
    move(
      slides.findIndex((s) => s.id === dragId),
      slides.findIndex((s) => s.id === targetId)
    );
  };

  return (
    <AdminLayout title="News Slides" description="Manage the slides shown in the News & Happenings section of the homepage.">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link href="/homepage" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <Settings2 className="h-4 w-4" />
          Section title, autoplay and show/hide are on the Homepage page
        </Link>
        <Button onClick={() => setEditing("new")} className="gap-2">
          <Plus className="h-4 w-4" />
          Add Slide
        </Button>
      </div>

      {trimCount > 0 && (
        <p role="status" className="mb-4 rounded-lg border border-yellow-200 bg-yellow-50 p-3 text-sm text-yellow-900">
          {trimCount} slide{trimCount > 1 ? "s are" : " is"} longer than the allowed length. Open {trimCount > 1 ? "them" : "it"} and shorten the text before saving.
        </p>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : slides.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <Newspaper className="h-10 w-10 text-muted-foreground" />
            <p className="font-medium">No slides yet</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Add your first slide: a short announcement, a reminder, or a pinned event.
            </p>
            <Button onClick={() => setEditing("new")} className="gap-2">
              <Plus className="h-4 w-4" />
              Add Slide
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <p className="mb-3 text-xs text-muted-foreground">Drag the handle or use the arrows to change the order visitors see.</p>
          <ul className="grid gap-3">
            {slides.map((slide, index) => {
              const status = slideStatus(slide);
              const title = slide.title || slide.event?.title || "Untitled slide";
              const style = CATEGORY_STYLE[slide.category];
              return (
                <li
                  key={slide.id}
                  draggable
                  onDragStart={() => setDragId(slide.id)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOverId(slide.id);
                  }}
                  onDragLeave={() => setOverId((id) => (id === slide.id ? null : id))}
                  onDrop={() => {
                    onDrop(slide.id);
                    setDragId(null);
                    setOverId(null);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setOverId(null);
                  }}
                  className={cn(dragId === slide.id && "opacity-50")}
                >
                  <Card className={cn(!slide.isActive && "border-dashed opacity-75", overId === slide.id && dragId !== slide.id && "ring-2 ring-primary")}>
                    <CardContent className="flex items-start gap-3 p-4">
                      <GripVertical className="mt-1 h-5 w-5 flex-shrink-0 cursor-grab text-muted-foreground" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                          <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ring-1 ring-inset", style.badge)}>
                            {CATEGORY_LABEL[slide.category]}
                          </span>
                          <Badge variant={status.variant}>{status.label}</Badge>
                          {needsTrimming(slide) && <Badge variant="warning">Needs trimming</Badge>}
                        </div>
                        <h3 className="truncate font-semibold">{title}</h3>
                        {slide.body && <p className="line-clamp-2 text-sm text-muted-foreground">{slide.body}</p>}
                      </div>
                      <div className="flex flex-shrink-0 items-center gap-1">
                        <Switch checked={slide.isActive} onCheckedChange={() => void toggleActive(slide)} aria-label={`Show "${title}" on the website`} />
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => move(index, index - 1)} disabled={index === 0} aria-label="Move up">
                          <ArrowUp className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => move(index, index + 1)} disabled={index === slides.length - 1} aria-label="Move down">
                          <ArrowDown className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditing(slide)} aria-label="Edit slide">
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => setDeleting(slide)} aria-label="Delete slide">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {editing && (
        <SlideEditor
          key={editing === "new" ? "new" : editing.id}
          slide={editing === "new" ? null : editing}
          events={events}
          saving={saving}
          onSave={(d) => void save(d)}
          onClose={() => setEditing(null)}
        />
      )}

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this slide?</AlertDialogTitle>
            <AlertDialogDescription>This removes it from the website permanently. To hide it temporarily, switch it off instead.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
}
