import { useEffect, useRef, useState } from "react";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import AdminLayout from "@/components/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { eventsApi, pastoralUnitApi, galleryApi, parishInfoApi, type Event, type GalleryImage } from "@/lib/api";
import { isArchivedEvent } from "@/lib/eventArchive";
import { Plus, Pencil, Trash2, Calendar, CalendarDays, ImagePlus, X, Images } from "lucide-react";
import { formatDate } from "@/lib/utils";
import { ImageGallerySelector } from "@/components/uploads/ImageGallerySelector";

/** Sort events chronologically: ISO date strings first (earliest → latest), then time within same day. Non-ISO dates (recurring) sort last. */
function sortByDateTime(a: Event, b: Event): number {
  const aDate = Date.parse(a.date);
  const bDate = Date.parse(b.date);
  const aValid = !isNaN(aDate);
  const bValid = !isNaN(bDate);
  if (aValid && bValid) {
    if (aDate !== bDate) return aDate - bDate;
    return parseTime(a.time) - parseTime(b.time);
  }
  if (aValid) return -1;
  if (bValid) return 1;
  return a.date.localeCompare(b.date);
}

function parseTime(t: string): number {
  const m = t.match(/(\d+)(?::(\d+))?\s*(am|pm)?/i);
  if (!m) return 0;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2] ?? "0", 10);
  const period = (m[3] ?? "").toLowerCase();
  if (period === "pm" && h !== 12) h += 12;
  if (period === "am" && h === 12) h = 0;
  return h * 60 + min;
}

const CATEGORIES = ["Mass", "Prayer", "Community", "Learning", "Sacraments", "Special", "Service", "Youth", "Other"];

const locationEntrySchema = z.object({
  location: z.string().min(1, "Location required"),
  time: z.string().min(1, "Time required"),
});

const eventSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().min(1, "Description is required"),
  date: z.string().min(1, "Date is required"),
  endDate: z.string().optional(),
  locationEntries: z.array(locationEntrySchema).min(1, "At least one location is required"),
  category: z.string().min(1, "Category is required"),
  isRecurring: z.boolean(),
  recurringPattern: z.string().optional(),
  isPublished: z.boolean(),
});

type EventForm = z.infer<typeof eventSchema>;

function parseLocationTimes(lt: string | null | undefined): Array<{location: string; time: string}> {
  if (!lt) return [];
  try { return JSON.parse(lt); } catch { return []; }
}

function formDefault(event?: Event): EventForm {
  const parsed = parseLocationTimes(event?.locationTimes);
  const entries = parsed.length > 0
    ? parsed
    : [{ location: event?.location ?? "", time: event?.time ?? "" }];
  return {
    title: event?.title ?? "",
    description: event?.description ?? "",
    date: event?.date ?? "",
    endDate: event?.endDate ?? "",
    locationEntries: entries,
    category: event?.category ?? "Mass",
    isRecurring: event?.isRecurring ?? false,
    recurringPattern: event?.recurringPattern ?? "",
    isPublished: event?.isPublished ?? true,
  };
}

const categoryColor: Record<string, string> = {
  Mass: "bg-orange-100 text-orange-700",
  Prayer: "bg-blue-100 text-blue-700",
  Community: "bg-green-100 text-green-700",
  Learning: "bg-purple-100 text-purple-700",
  Sacraments: "bg-yellow-100 text-yellow-700",
  Special: "bg-pink-100 text-pink-700",
  Service: "bg-teal-100 text-teal-700",
  Youth: "bg-cyan-100 text-cyan-700",
  Other: "bg-gray-100 text-gray-700",
};

export default function Events() {
  const [events, setEvents] = useState<Event[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | "published" | "draft">("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Event | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [parishLocations, setParishLocations] = useState<string[]>([]);

  // Past-events retention (site-wide, stored on parish_info)
  const [retentionDays, setRetentionDays] = useState(90);
  const [retentionInput, setRetentionInput] = useState("90");
  const [savingRetention, setSavingRetention] = useState(false);

  useEffect(() => {
    parishInfoApi.get()
      .then((res) => {
        setRetentionDays(res.data.pastEventsRetentionDays);
        setRetentionInput(String(res.data.pastEventsRetentionDays));
      })
      .catch(() => { /* keep defaults */ });
  }, []);

  const retentionValue = Number(retentionInput);
  const retentionValid = retentionInput.trim() !== "" && Number.isInteger(retentionValue) && retentionValue >= 0 && retentionValue <= 3650;

  const saveRetention = async () => {
    if (!retentionValid) return;
    setSavingRetention(true);
    try {
      await parishInfoApi.update({ pastEventsRetentionDays: retentionValue });
      setRetentionDays(retentionValue);
      toast.success("Past events setting saved");
    } catch {
      toast.error("Failed to save setting");
    } finally {
      setSavingRetention(false);
    }
  };

  // Load parish locations for the datalist once on mount
  useEffect(() => {
    pastoralUnitApi.getAll()
      .then((res) => {
        setParishLocations(
          res.data
            .filter((p) => p.isActive)
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((p) => `${p.name} — ${[p.address, p.city].filter(Boolean).join(", ")}`)
        );
      })
      .catch(() => { /* non-critical */ });
  }, []);

  // Image upload
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const form = useForm<EventForm>({
    resolver: zodResolver(eventSchema),
    defaultValues: formDefault(),
  });

  const { fields: locFields, append: appendLoc, remove: removeLoc } = useFieldArray({
    control: form.control,
    name: "locationEntries",
  });

  const load = () => {
    setIsLoading(true);
    eventsApi
      .getAll()
      .then((res) => setEvents(res.data))
      .catch(() => toast.error("Failed to load events"))
      .finally(() => setIsLoading(false));
  };

  useEffect(() => { load(); }, []);

  const filtered = events.filter((e) => {
    if (filter === "published") return e.isPublished;
    if (filter === "draft") return !e.isPublished;
    return true;
  }).sort(sortByDateTime);

  const openCreate = () => {
    setEditing(null);
    setImageUrl(null);
    form.reset(formDefault());
    setDialogOpen(true);
  };

  const openEdit = (event: Event) => {
    setEditing(event);
    setImageUrl(event.imageUrl ?? null);
    form.reset(formDefault(event));
    setDialogOpen(true);
  };

  const onSubmit = async (data: EventForm) => {
    setSaving(true);
    const firstEntry = data.locationEntries[0];
    const payload = {
      title: data.title,
      description: data.description,
      date: data.date,
      endDate: data.endDate || undefined,
      time: firstEntry.time,
      location: firstEntry.location,
      locationTimes: JSON.stringify(data.locationEntries),
      category: data.category,
      isRecurring: data.isRecurring,
      recurringPattern: data.recurringPattern || undefined,
      isPublished: data.isPublished,
    };
    try {
      if (editing) {
        await eventsApi.update(editing.id, payload);
        toast.success("Event updated");
      } else {
        await eventsApi.create(payload);
        toast.success("Event created");
      }
      setDialogOpen(false);
      load();
    } catch {
      toast.error("Failed to save — please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file");
      return;
    }
    if (!editing) {
      toast.error("Save the event first, then upload an image");
      return;
    }
    setUploadingImage(true);
    const formData = new FormData();
    formData.append("file", file);
    try {
      const res = await eventsApi.uploadImage(editing.id, formData);
      setImageUrl(res.data.imageUrl ?? null);
      toast.success("Image uploaded");
      load();
    } catch {
      toast.error("Failed to upload image");
    } finally {
      setUploadingImage(false);
      if (imageInputRef.current) imageInputRef.current.value = "";
    }
  };

  const handleRemoveImage = async () => {
    if (!editing) return;
    try {
      await eventsApi.update(editing.id, { imageUrl: undefined });
      setImageUrl(null);
      toast.success("Image removed");
      load();
    } catch {
      toast.error("Failed to remove image");
    }
  };

  const handleGalleryImageSelect = async (galleryImage: GalleryImage) => {
    if (!editing) return;
    setUploadingImage(true);
    try {
      await eventsApi.update(editing.id, { imageUrl: galleryImage.url });
      setImageUrl(galleryImage.url);
      setGalleryOpen(false);
      toast.success("Image selected from gallery");
      load();
    } catch {
      toast.error("Failed to set image from gallery");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this event permanently?")) return;
    setDeletingId(id);
    try {
      await eventsApi.delete(id);
      toast.success("Event deleted");
      setEvents((prev) => prev.filter((e) => e.id !== id));
    } catch {
      toast.error("Failed to delete");
    } finally {
      setDeletingId(null);
    }
  };

  const togglePublished = async (event: Event) => {
    try {
      await eventsApi.update(event.id, { isPublished: !event.isPublished });
      setEvents((prev) =>
        prev.map((e) => (e.id === event.id ? { ...e, isPublished: !e.isPublished } : e))
      );
    } catch {
      toast.error("Failed to update");
    }
  };

  return (
    <AdminLayout
      title="Events"
      description="Create and manage parish events and activities."
    >
      <Card className="mb-6">
        <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="retentionDays">Keep past events on the public site for (days)</Label>
            <p className="text-xs text-muted-foreground">
              Events older than this are hidden from the public "Past Events" list. They stay published and are
              marked "Archived" here. Use 0 to never hide past events.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Input
              id="retentionDays"
              type="number"
              min={0}
              max={3650}
              step={1}
              className="w-24"
              value={retentionInput}
              onChange={(e) => setRetentionInput(e.target.value)}
              aria-invalid={!retentionValid}
            />
            <Button
              onClick={() => void saveRetention()}
              disabled={!retentionValid || savingRetention || retentionValue === retentionDays}
            >
              {savingRetention ? "Saving…" : "Save"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between mb-6">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as typeof filter)}>
          <TabsList>
            <TabsTrigger value="all">All ({events.length})</TabsTrigger>
            <TabsTrigger value="published">Published ({events.filter((e) => e.isPublished).length})</TabsTrigger>
            <TabsTrigger value="draft">Drafts ({events.filter((e) => !e.isPublished).length})</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button onClick={openCreate} className="gap-2 bg-primary hover:bg-primary/90">
          <Plus className="h-4 w-4" />
          Add Event
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState onAdd={openCreate} />
      ) : (
        <div className="grid gap-3">
          {filtered.map((event) => (
            <Card key={event.id} className={event.isPublished ? "" : "opacity-70 border-dashed"}>
              <CardContent className="flex items-start gap-4 p-5">
                <div className={`mt-1 rounded-lg px-2.5 py-1 text-xs font-semibold flex-shrink-0 ${categoryColor[event.category] ?? "bg-gray-100 text-gray-700"}`}>
                  {event.category}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <h3 className="font-semibold font-playfair">{event.title}</h3>
                    {!event.isPublished && <Badge variant="warning">Draft</Badge>}
                    {event.isRecurring && <Badge variant="outline">Recurring</Badge>}
                    {isArchivedEvent(event, retentionDays) && (
                      <Badge variant="outline" title="Too old to appear under Past Events on the public site. Still published.">
                        Archived
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground line-clamp-1 mb-2">{event.description}</p>
                  <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {event.isRecurring ? event.date : formatDate(event.date)}
                    </span>
                    <span>{event.time}</span>
                    <span>{event.location}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <Switch
                    checked={event.isPublished}
                    onCheckedChange={() => void togglePublished(event)}
                    aria-label="Toggle published"
                  />
                  <Button variant="ghost" size="icon" onClick={() => openEdit(event)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-destructive hover:text-destructive"
                    onClick={() => void handleDelete(event.id)}
                    disabled={deletingId === event.id}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Event" : "New Event"}</DialogTitle>
          </DialogHeader>

          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Title</Label>
              <Input placeholder="e.g. Youth Group Meeting" {...form.register("title")} />
              {form.formState.errors.title && (
                <p className="text-xs text-destructive">{form.formState.errors.title.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea rows={3} placeholder="Brief description of the event…" {...form.register("description")} />
              {form.formState.errors.description && (
                <p className="text-xs text-destructive">{form.formState.errors.description.message}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Date</Label>
                <Input type="date" {...form.register("date")} />
                {form.formState.errors.date && (
                  <p className="text-xs text-destructive">{form.formState.errors.date.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>End Date (optional)</Label>
                <Input type="date" {...form.register("endDate")} />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Locations &amp; Times</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1 h-7 text-xs"
                  onClick={() => appendLoc({ location: "", time: "" })}
                >
                  <Plus className="h-3 w-3" /> Add Location
                </Button>
              </div>
              {locFields.map((field, i) => (
                <div key={field.id} className="flex gap-2 items-start p-3 border border-orange-100 rounded-lg bg-orange-50/40">
                  <div className="flex-1 space-y-2">
                    <Input
                      placeholder="Location"
                      list="parish-locations-datalist"
                      {...form.register(`locationEntries.${i}.location`)}
                    />
                    <Input
                      placeholder="Time e.g. 9:00 AM"
                      {...form.register(`locationEntries.${i}.time`)}
                    />
                    {(form.formState.errors.locationEntries?.[i]?.location || form.formState.errors.locationEntries?.[i]?.time) && (
                      <p className="text-xs text-destructive">Location and time are required</p>
                    )}
                  </div>
                  {locFields.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" onClick={() => removeLoc(i)} className="flex-shrink-0 mt-0.5">
                      <X className="h-4 w-4 text-destructive" />
                    </Button>
                  )}
                </div>
              ))}
              <datalist id="parish-locations-datalist">
                {parishLocations.map((loc) => (
                  <option key={loc} value={loc} />
                ))}
              </datalist>
              {form.formState.errors.locationEntries && !Array.isArray(form.formState.errors.locationEntries) && (
                <p className="text-xs text-destructive">{form.formState.errors.locationEntries.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select
                value={form.watch("category")}
                onValueChange={(v) => form.setValue("category", v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Event Image (optional)</Label>
              <div className="border rounded-lg p-3 space-y-3">
                {imageUrl ? (
                  <div className="relative w-full h-40 rounded overflow-hidden bg-gray-100">
                    <img src={imageUrl} alt="Event" className="w-full h-full object-cover" />
                    {editing && (
                      <button
                        type="button"
                        onClick={handleRemoveImage}
                        className="absolute top-2 right-2 bg-black/60 hover:bg-black/80 text-white rounded-full p-1 transition-colors"
                        title="Remove image"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-center h-32 rounded bg-gray-50 border-dashed border border-gray-200">
                    <div className="text-center text-muted-foreground">
                      <ImagePlus className="h-8 w-8 mx-auto mb-1 opacity-40" />
                      <p className="text-xs">{editing ? "No image uploaded" : "Save event first to upload"}</p>
                    </div>
                  </div>
                )}
                {editing && (
                  <>
                    <Tabs defaultValue="upload" className="w-full">
                      <TabsList className="grid w-full grid-cols-2 h-auto mb-3">
                        <TabsTrigger value="upload" className="flex items-center gap-1.5 text-xs">
                          <ImagePlus className="h-3.5 w-3.5" />
                          Upload
                        </TabsTrigger>
                        <TabsTrigger value="gallery" className="flex items-center gap-1.5 text-xs">
                          <Images className="h-3.5 w-3.5" />
                          Gallery
                        </TabsTrigger>
                      </TabsList>
                      <TabsContent value="upload" className="space-y-2 mt-3">
                        <input
                          ref={imageInputRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={handleImageUpload}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full"
                          disabled={uploadingImage}
                          onClick={() => imageInputRef.current?.click()}
                        >
                          <ImagePlus className="h-4 w-4 mr-1.5" />
                          {uploadingImage ? "Uploading…" : imageUrl ? "Replace Image" : "Upload Image"}
                        </Button>
                      </TabsContent>
                      <TabsContent value="gallery" className="space-y-2 mt-3">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full"
                          disabled={uploadingImage}
                          onClick={() => setGalleryOpen(true)}
                        >
                          <Images className="h-4 w-4 mr-1.5" />
                          Browse Gallery
                        </Button>
                      </TabsContent>
                    </Tabs>
                  </>
                )}
              </div>
              <ImageGallerySelector
                open={galleryOpen}
                onClose={() => setGalleryOpen(false)}
                onSelect={handleGalleryImageSelect}
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <Switch
                  id="isRecurring"
                  checked={form.watch("isRecurring")}
                  onCheckedChange={(v) => form.setValue("isRecurring", v)}
                />
                <Label htmlFor="isRecurring">Recurring event</Label>
              </div>
              {form.watch("isRecurring") && (
                <Input
                  placeholder="e.g. Every Sunday, Weekly on Fridays…"
                  {...form.register("recurringPattern")}
                />
              )}
              <div className="flex items-center gap-3">
                <Switch
                  id="isPublished"
                  checked={form.watch("isPublished")}
                  onCheckedChange={(v) => form.setValue("isPublished", v)}
                />
                <Label htmlFor="isPublished">Publish to public site</Label>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving} className="bg-primary hover:bg-primary/90">
                {saving ? "Saving…" : editing ? "Save Changes" : "Create Event"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="h-16 w-16 rounded-full bg-orange-50 flex items-center justify-center mb-4">
        <CalendarDays className="h-8 w-8 text-primary" />
      </div>
      <h3 className="font-playfair text-lg font-semibold mb-1">No events yet</h3>
      <p className="text-sm text-muted-foreground mb-6">Add parish events to display them on the public site.</p>
      <Button onClick={onAdd} className="bg-primary hover:bg-primary/90 gap-2">
        <Plus className="h-4 w-4" /> Add First Event
      </Button>
    </div>
  );
}
