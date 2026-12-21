using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;
using OfficeIMO.OneNote;

namespace NoxOneNoteWriter;

internal sealed class WriterRequest {
    [JsonPropertyName("op")]
    public string Op { get; set; } = string.Empty;

    [JsonPropertyName("sectionBase64")]
    public string SectionBase64 { get; set; } = string.Empty;

    [JsonPropertyName("pageId")]
    public string? PageId { get; set; }

    [JsonPropertyName("title")]
    public string? Title { get; set; }

    [JsonPropertyName("textEdits")]
    public List<TextEditRequest>? TextEdits { get; set; }

    [JsonPropertyName("newTextBoxes")]
    public List<TextBoxRequest>? NewTextBoxes { get; set; }

    [JsonPropertyName("images")]
    public List<ImageRequest>? Images { get; set; }

    [JsonPropertyName("maxOutputBytes")]
    public long? MaxOutputBytes { get; set; }
}

internal sealed class TextEditRequest {
    [JsonPropertyName("pageId")]
    public string PageId { get; set; } = string.Empty;

    [JsonPropertyName("objectId")]
    public string ObjectId { get; set; } = string.Empty;

    [JsonPropertyName("text")]
    public string Text { get; set; } = string.Empty;

    [JsonPropertyName("expectedText")]
    public string ExpectedText { get; set; } = string.Empty;
}

internal sealed class TextBoxRequest {
    [JsonPropertyName("elementId")]
    public string ElementId { get; set; } = string.Empty;

    [JsonPropertyName("text")]
    public string Text { get; set; } = string.Empty;

    [JsonPropertyName("x")]
    public double X { get; set; }

    [JsonPropertyName("y")]
    public double Y { get; set; }

    [JsonPropertyName("width")]
    public double Width { get; set; }

    [JsonPropertyName("fontSize")]
    public double? FontSize { get; set; }

    [JsonPropertyName("markdown")]
    public bool Markdown { get; set; }
}

internal sealed class ImageRequest {
    [JsonPropertyName("elementId")]
    public string ElementId { get; set; } = string.Empty;

    [JsonPropertyName("objectId")]
    public string? ObjectId { get; set; }

    [JsonPropertyName("extension")]
    public string Extension { get; set; } = "png";

    [JsonPropertyName("bytes")]
    public string Bytes { get; set; } = string.Empty;

    [JsonPropertyName("x")]
    public double X { get; set; }

    [JsonPropertyName("y")]
    public double Y { get; set; }

    [JsonPropertyName("width")]
    public double Width { get; set; }

    [JsonPropertyName("height")]
    public double Height { get; set; }
}

internal sealed class WriterResponse {
    [JsonPropertyName("ok")]
    public bool Ok { get; set; }

    [JsonPropertyName("error")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Error { get; set; }

    [JsonPropertyName("sectionBase64")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? SectionBase64 { get; set; }

    [JsonPropertyName("pageId")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? PageId { get; set; }

    [JsonPropertyName("mappedTextBoxes")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Dictionary<string, string>? MappedTextBoxes { get; set; }

    [JsonPropertyName("mappedImages")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Dictionary<string, string>? MappedImages { get; set; }
}

internal static class Program {
    private const long DefaultMaxSectionBytes = 32 * 1024 * 1024;
    private const long MaxSingleImageBytes = 16 * 1024 * 1024;
    private const double PixelsPerHalfInch = 48.0;
    private static readonly Guid CachedPageMetadataXorGuid = new("22a8c031-3600-42ee-b714-d7acda2435e8");

    private static readonly PropertyInfo? OutlineElementWrapperProp =
        typeof(OneNoteOutline).GetProperty(
            "IsOutlineElementWrapper",
            BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public);

    private static readonly PropertyInfo? PayloadObjectIdProp =
        typeof(OneNoteBinaryElement).GetProperty(
            "PayloadObjectId",
            BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public);

    private static readonly PropertyInfo? PayloadFileDataIdProp =
        typeof(OneNoteBinaryElement).GetProperty(
            "PayloadFileDataId",
            BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public);

    private static readonly PropertyInfo? PictureContainerObjectIdProp =
        typeof(OneNoteImage).GetProperty(
            "PictureContainerObjectId",
            BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public);

    private static readonly PropertyInfo? WebPictureContainerObjectIdProp =
        typeof(OneNoteImage).GetProperty(
            "WebPictureContainerObjectId",
            BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public);

    private static readonly PropertyInfo? InkStrokeObjectIdsProp =
        typeof(OneNoteInk).GetProperty(
            "StrokeObjectIds",
            BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public);

    private static readonly PropertyInfo? InkStrokePropertyObjectIdsProp =
        typeof(OneNoteInk).GetProperty(
            "StrokePropertyObjectIds",
            BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public);

    // OneNote lets many ink strokes share one stroke-property object (e.g. same pen), but
    // OfficeIMO's writer emits one property object per stroke while reusing the loaded ID,
    // producing duplicate object IDs ("object identity is empty, duplicated, or cannot be
    // represented as a CompactID"). Drop any reused or non-compact stroke IDs so the writer
    // allocates fresh ones.
    private static void DedupeInkObjectIds(OneNoteSection section) {
        if (InkStrokeObjectIdsProp == null || InkStrokePropertyObjectIdsProp == null) {
            throw new InvalidOperationException("OfficeIMO OneNoteInk stroke ID properties were not found.");
        }
        foreach (var page in section.Pages) {
            var seen = new HashSet<(Guid, uint)>();
            foreach (var ink in EnumerateElements(page).OfType<OneNoteInk>()) {
                foreach (var prop in new[] { InkStrokeObjectIdsProp, InkStrokePropertyObjectIdsProp }) {
                    if (prop.GetValue(ink) is not System.Collections.IDictionary ids) continue;
                    var drop = new List<object>();
                    foreach (System.Collections.DictionaryEntry entry in ids) {
                        if (entry.Value is not OneNoteExtendedGuid id ||
                            id.Identifier == Guid.Empty || id.Value == 0 || id.Value > 255 ||
                            !seen.Add((id.Identifier, id.Value))) {
                            drop.Add(entry.Key);
                        }
                    }
                    foreach (var key in drop) ids.Remove(key);
                }
            }
        }
    }

    private static void EnsureReflectionHooks() {
        if (OutlineElementWrapperProp == null) {
            throw new InvalidOperationException("OfficeIMO OneNoteOutline.IsOutlineElementWrapper property was not found.");
        }
        if (PayloadObjectIdProp == null) {
            throw new InvalidOperationException("OfficeIMO OneNoteBinaryElement.PayloadObjectId property was not found.");
        }
        if (PayloadFileDataIdProp == null) {
            throw new InvalidOperationException("OfficeIMO OneNoteBinaryElement.PayloadFileDataId property was not found.");
        }
        if (PictureContainerObjectIdProp == null) {
            throw new InvalidOperationException("OfficeIMO OneNoteImage.PictureContainerObjectId property was not found.");
        }
        if (WebPictureContainerObjectIdProp == null) {
            throw new InvalidOperationException("OfficeIMO OneNoteImage.WebPictureContainerObjectId property was not found.");
        }
    }

    private static long MaxBase64Length(long maxRawBytes) => ((maxRawBytes + 2) / 3) * 4;

    private static void ResetImagePayloadIdentity(OneNoteImage image) {
        EnsureReflectionHooks();
        PayloadObjectIdProp!.SetValue(image, null);
        PayloadFileDataIdProp!.SetValue(image, null);
        PictureContainerObjectIdProp!.SetValue(image, null);
        WebPictureContainerObjectIdProp!.SetValue(image, null);
    }

    private static OneNoteOutline WrapInOutlineElement(OneNoteElement child) {
        EnsureReflectionHooks();
        var wrapper = new OneNoteOutline();
        OutlineElementWrapperProp!.SetValue(wrapper, true);
        wrapper.Children.Add(child);
        return wrapper;
    }

    private static readonly JsonSerializerOptions JsonOptions = new() {
        PropertyNameCaseInsensitive = true,
    };

    public static int Main(string[] args) {
        try {
            var inputJson = Console.In.ReadToEnd();
            if (string.IsNullOrWhiteSpace(inputJson)) {
                WriteResponse(new WriterResponse { Ok = false, Error = "Empty request payload." });
                return 1;
            }

            var req = JsonSerializer.Deserialize<WriterRequest>(inputJson, JsonOptions);
            if (req == null) {
                WriteResponse(new WriterResponse { Ok = false, Error = "Invalid JSON request." });
                return 1;
            }

            var response = Execute(req);
            WriteResponse(response);
            return response.Ok ? 0 : 1;
        } catch (Exception ex) {
            WriteResponse(new WriterResponse { Ok = false, Error = ex.Message });
            return 1;
        }
    }

    private static void WriteResponse(WriterResponse response) {
        Console.Out.Write(JsonSerializer.Serialize(response, JsonOptions));
    }

    private static WriterResponse Execute(WriterRequest req) {
        EnsureReflectionHooks();
        var maxBytes = req.MaxOutputBytes is > 0
            ? Math.Min(req.MaxOutputBytes.Value, DefaultMaxSectionBytes)
            : DefaultMaxSectionBytes;
        if (req.SectionBase64.Length > MaxBase64Length(maxBytes)) {
            throw new InvalidOperationException("The OneNote section exceeds 32 MiB.");
        }
        var inputBytes = Convert.FromBase64String(req.SectionBase64);
        if (inputBytes.Length > maxBytes) {
            throw new InvalidOperationException("The OneNote section exceeds 32 MiB.");
        }

        using var inputStream = new MemoryStream(inputBytes, writable: false);
        using var section = OneNoteSection.Load(inputStream);

        var trackedTextBoxes = new List<(string ElementId, OneNoteParagraph Paragraph)>();
        var trackedImages = new List<(string ElementId, OneNoteImage Image)>();
        OneNotePage? createdPage = null;
        var modified = false;

        switch (req.Op) {
            case "create-page": {
                var safeTitle = string.IsNullOrWhiteSpace(req.Title) ? "Untitled page" : req.Title.Trim();
                var now = DateTime.UtcNow;
                var page = new OneNotePage {
                    Title = safeTitle,
                    CreatedUtc = now,
                    LastModifiedUtc = now,
                };
                section.Pages.Add(page);
                createdPage = page;
                modified = true;

                if (req.NewTextBoxes is { Count: > 0 }) {
                    ApplyTextBoxes(page, req.NewTextBoxes, trackedTextBoxes);
                }
                if (req.Images is { Count: > 0 }) {
                    ApplyImages(page, req.Images, trackedImages);
                }
                break;
            }

            case "delete-page": {
                if (string.IsNullOrWhiteSpace(req.PageId)) {
                    throw new InvalidOperationException("The current OneNote page or object ID is unavailable or ambiguous.");
                }
                var target = FindPage(section, req.PageId);
                section.Pages.Remove(target);
                modified = true;
                break;
            }

            case "mutate-page": {
                if (req.TextEdits is { Count: > 0 }) {
                    foreach (var edit in req.TextEdits) {
                        var page = FindPage(section, edit.PageId);
                        if (ApplyTextEdit(page, edit)) {
                            modified = true;
                        }
                    }
                }
                if (req.NewTextBoxes is { Count: > 0 }) {
                    var pageId = req.PageId ?? throw new InvalidOperationException("Missing pageId for newTextBoxes.");
                    var page = FindPage(section, pageId);
                    if (ApplyTextBoxes(page, req.NewTextBoxes, trackedTextBoxes)) {
                        modified = true;
                    }
                }
                if (req.Images is { Count: > 0 }) {
                    var pageId = req.PageId ?? throw new InvalidOperationException("Missing pageId for images.");
                    var page = FindPage(section, pageId);
                    if (ApplyImages(page, req.Images, trackedImages)) {
                        modified = true;
                    }
                }
                break;
            }

            default:
                throw new InvalidOperationException($"Unsupported OfficeIMO writer operation: {req.Op}");
        }

        byte[] outputBytes;
        if (!modified) {
            outputBytes = inputBytes;
        } else {
            // Emit clean canonical desktop MS-ONESTORE (RevisionStore) .one format.
            // 1) OfficeIMO's FSSHTTP writer omits StorageIndexManifestMapping (0x10) and writes null serials,
            //    which SharePoint/OneNote Online rejects.
            // 2) Carrying FSSHTTP opaque objects/properties (PreserveUnknownData = true) into a RevisionStore
            //    file causes SharePoint/OneNote Online to reject the re-uploaded section ("We're Sorry").
            //    Clean canonical RevisionStore output is ingested and converted natively by SharePoint.
            var saveOptions = new OneNoteSaveOptions {
                StorageFormat = OneNoteStorageFormat.RevisionStore,
                PreserveUnknownData = false,
                ValidateRoundTrip = true,
                MaxOutputBytes = maxBytes,
            };
            DedupeInkObjectIds(section);
            outputBytes = section.ToBytes(saveOptions);
            FixCachedPageMetadataIds(outputBytes);
            // Re-verify the patched section still loads cleanly with OfficeIMO.
            using (var verifyStream = new MemoryStream(outputBytes, writable: false)) {
                using var _ = OneNoteSection.Load(verifyStream);
            }
            if (outputBytes.Length > maxBytes) {
                throw new InvalidOperationException("The staged OneNote section exceeds 32 MiB.");
            }
        }

        var resultPageId = createdPage != null
            ? createdPage.Id?.ToString()
            : req.PageId;

        var mappedTextBoxes = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (elementId, paragraph) in trackedTextBoxes) {
            if (paragraph.Id != null) {
                mappedTextBoxes[elementId] = paragraph.Id.ToString();
            }
        }

        var mappedImages = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (elementId, image) in trackedImages) {
            if (image.Id != null) {
                mappedImages[elementId] = image.Id.ToString();
            }
        }

        return new WriterResponse {
            Ok = true,
            SectionBase64 = Convert.ToBase64String(outputBytes),
            PageId = resultPageId,
            MappedTextBoxes = mappedTextBoxes.Count > 0 ? mappedTextBoxes : null,
            MappedImages = mappedImages.Count > 0 ? mappedImages : null,
        };
    }

    private static OneNotePage FindPage(OneNoteSection section, string pageId) {
        var matches = section.Pages
            .Where(p => string.Equals(p.Id?.ToString(), pageId, StringComparison.OrdinalIgnoreCase))
            .ToList();
        if (matches.Count != 1) {
            throw new InvalidOperationException("The current OneNote page or object ID is unavailable or ambiguous.");
        }
        return matches[0];
    }

    private static bool ApplyTextEdit(OneNotePage page, TextEditRequest edit) {
        RequireValidText(edit.Text);
        if (page.IsReadOnly == true) {
            throw new InvalidOperationException("The OneNote object is not a supported plain-text paragraph.");
        }

        var paragraphs = EnumerateElements(page).OfType<OneNoteParagraph>()
            .Where(p => string.Equals(p.Id?.ToString(), edit.ObjectId, StringComparison.OrdinalIgnoreCase))
            .ToList();
        if (paragraphs.Count != 1) {
            throw new InvalidOperationException("The current OneNote page or object ID is unavailable or ambiguous.");
        }

        var target = paragraphs[0];
        if (target.List != null || target.Tags.Count > 0) {
            throw new InvalidOperationException("The OneNote object is not a supported plain-text paragraph.");
        }
        if (target.Runs.Any(r => !string.IsNullOrEmpty(r.Hyperlink) || r.MathExpression != null || r.Style.IsMath == true)) {
            throw new InvalidOperationException("The OneNote object is not a supported plain-text paragraph.");
        }

        var currentText = NormalizeLineBreaks(string.Concat(target.Runs.Select(r => r.Text)));
        if (!string.Equals(currentText, edit.ExpectedText, StringComparison.Ordinal)) {
            throw new InvalidOperationException("The current OneNote text differs from expectedText.");
        }

        if (string.Equals(edit.Text, edit.ExpectedText, StringComparison.Ordinal)) {
            return false;
        }

        if (target.Runs.Count == 0) {
            target.Runs.Add(new OneNoteTextRun { Text = edit.Text });
        } else {
            target.Runs[0].Text = edit.Text;
            while (target.Runs.Count > 1) {
                target.Runs.RemoveAt(target.Runs.Count - 1);
            }
        }
        page.LastModifiedUtc = DateTime.UtcNow;
        return true;
    }

    private static bool ApplyTextBoxes(
        OneNotePage page,
        List<TextBoxRequest> boxes,
        List<(string ElementId, OneNoteParagraph Paragraph)> trackedTextBoxes) {
        if (page.IsReadOnly == true) {
            throw new InvalidOperationException("Text boxes require a writable OneNote page.");
        }

        var changed = false;
        foreach (var box in boxes) {
            RequireValidBoxText(box.Text);
            if (string.IsNullOrEmpty(box.ElementId) || box.ElementId.Length > 256 ||
                !double.IsFinite(box.X) || !double.IsFinite(box.Y) || !double.IsFinite(box.Width) ||
                box.Width <= 0 ||
                (box.FontSize.HasValue && (!double.IsFinite(box.FontSize.Value) || box.FontSize.Value <= 0))) {
                throw new InvalidOperationException("Invalid text box parameters.");
            }

            double? fontSizePt = box.FontSize.HasValue
                ? Math.Clamp(Math.Round(box.FontSize.Value * 1.5), 12.0, 288.0) / 2.0
                : null;

            var xHalfIn = box.X / PixelsPerHalfInch;
            var yHalfIn = box.Y / PixelsPerHalfInch;
            var wHalfIn = box.Width / PixelsPerHalfInch;

            var paragraphs = box.Markdown
                ? BuildMarkdownParagraphs(box.Text, fontSizePt)
                : BuildPlainParagraphs(box.Text, fontSizePt);

            if (paragraphs.Count == 0) continue;

            var outline = new OneNoteOutline {
                Layout = new OneNoteLayout {
                    X = xHalfIn,
                    Y = yHalfIn,
                    Width = wHalfIn,
                },
            };
            foreach (var p in paragraphs) {
                outline.Children.Add(p);
            }
            page.Outlines.Add(outline);
            trackedTextBoxes.Add((box.ElementId, paragraphs[0]));
            changed = true;
        }

        if (changed) {
            page.LastModifiedUtc = DateTime.UtcNow;
        }
        return changed;
    }

    private static bool ApplyImages(
        OneNotePage page,
        List<ImageRequest> images,
        List<(string ElementId, OneNoteImage Image)> trackedImages) {
        if (page.IsReadOnly == true) {
            throw new InvalidOperationException("Image staging requires a writable OneNote page.");
        }

        long totalEncoded = 0;
        long totalDecoded = 0;
        var maxTotalBase64 = MaxBase64Length(DefaultMaxSectionBytes);
        var maxSingleImageBase64 = MaxBase64Length(MaxSingleImageBytes);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var changed = false;

        foreach (var img in images) {
            totalEncoded += img.Bytes.Length;
            if (totalEncoded > maxTotalBase64) {
                throw new InvalidOperationException("Total staged image size exceeds 32 MiB.");
            }
            if (string.IsNullOrEmpty(img.ElementId) || img.ElementId.Length > 256 ||
                !double.IsFinite(img.X) || !double.IsFinite(img.Y) ||
                !double.IsFinite(img.Width) || !double.IsFinite(img.Height) ||
                img.Width <= 0 || img.Height <= 0) {
                throw new InvalidOperationException("Invalid image parameters.");
            }
            if (img.Extension != "png" && img.Extension != "jpg") {
                throw new InvalidOperationException("Only PNG and JPG images are supported.");
            }
            if (!seen.Add(img.ElementId)) {
                throw new InvalidOperationException($"Duplicate image elementId: {img.ElementId}");
            }
            if (img.Bytes.Length == 0 || img.Bytes.Length > maxSingleImageBase64) {
                throw new InvalidOperationException("Image payload is empty or exceeds 16 MiB.");
            }

            var data = Convert.FromBase64String(img.Bytes);
            totalDecoded += data.Length;
            if (totalDecoded > DefaultMaxSectionBytes) {
                throw new InvalidOperationException("Total staged image size exceeds 32 MiB.");
            }
            if (data.Length == 0 || data.Length > MaxSingleImageBytes) {
                throw new InvalidOperationException("Image payload is empty or exceeds 16 MiB.");
            }
            if (!HasValidImageSignature(data, img.Extension)) {
                throw new InvalidOperationException($"Image bytes do not match .{img.Extension} header.");
            }

            var xHalfIn = img.X / PixelsPerHalfInch;
            var yHalfIn = img.Y / PixelsPerHalfInch;
            var wHalfIn = img.Width / PixelsPerHalfInch;
            var hHalfIn = img.Height / PixelsPerHalfInch;
            var outlineWidthHalfIn = Math.Max(1.0, wHalfIn);
            var fileName = $"Image.{img.Extension}";
            var mediaType = img.Extension == "png" ? "image/png" : "image/jpeg";
            var sourceTag = $"{SourcePrefix}{img.ElementId}";

            (OneNoteOutline? Outline, OneNoteImage Image)? match = FindExistingImage(page, img.ObjectId, sourceTag);
            if (match.HasValue) {
                var (existingOutline, existingImage) = match.Value;
                var samePayload = existingImage.Payload?.Length == data.LongLength &&
                    existingImage.Payload.ToArray(MaxSingleImageBytes).AsSpan().SequenceEqual(data);
                var samePlacement = existingOutline != null &&
                    ApproxEqual(existingOutline.Layout?.X, xHalfIn) &&
                    ApproxEqual(existingOutline.Layout?.Y, yHalfIn) &&
                    ApproxEqual(existingImage.WidthHalfInches, wHalfIn) &&
                    ApproxEqual(existingImage.HeightHalfInches, hHalfIn);

                trackedImages.Add((img.ElementId, existingImage));
                if (samePayload && samePlacement) {
                    continue;
                }

                if (existingOutline != null) {
                    existingOutline.Layout = new OneNoteLayout {
                        X = xHalfIn,
                        Y = yHalfIn,
                        Width = outlineWidthHalfIn,
                    };
                    var directIdx = existingOutline.Children.IndexOf(existingImage);
                    if (directIdx >= 0) {
                        existingOutline.Children.RemoveAt(directIdx);
                        existingOutline.Children.Insert(directIdx, WrapInOutlineElement(existingImage));
                    }
                }
                existingImage.FileName = fileName;
                existingImage.MediaType = mediaType;
                existingImage.SourcePath = sourceTag;
                existingImage.WidthHalfInches = wHalfIn;
                existingImage.HeightHalfInches = hHalfIn;
                existingImage.SizeSetByUser = true;
                existingImage.Layout = new OneNoteLayout {
                    Width = wHalfIn,
                    Height = hHalfIn,
                };
                if (!samePayload) {
                    ResetImagePayloadIdentity(existingImage);
                }
                existingImage.Payload = OneNoteBinaryPayload.FromBytes(data);
                changed = true;
                continue;
            }

            var imageNode = new OneNoteImage {
                FileName = fileName,
                MediaType = mediaType,
                SourcePath = sourceTag,
                WidthHalfInches = wHalfIn,
                HeightHalfInches = hHalfIn,
                SizeSetByUser = true,
                Layout = new OneNoteLayout {
                    Width = wHalfIn,
                    Height = hHalfIn,
                },
                Payload = OneNoteBinaryPayload.FromBytes(data),
            };
            var outline = new OneNoteOutline {
                Layout = new OneNoteLayout {
                    X = xHalfIn,
                    Y = yHalfIn,
                    Width = outlineWidthHalfIn,
                },
            };
            // MS-ONE requires OutlineNode (0x6000c) children to be OutlineElementNode (0x6000d)
            // wrapping the ImageNode (0x60011); a bare ImageNode under OutlineNode is ignored by OneNote Online.
            outline.Children.Add(WrapInOutlineElement(imageNode));
            page.Outlines.Add(outline);
            trackedImages.Add((img.ElementId, imageNode));
            changed = true;
        }

        if (changed) {
            page.LastModifiedUtc = DateTime.UtcNow;
        }
        return changed;
    }

    private static (OneNoteOutline? Outline, OneNoteImage Image)? FindExistingImage(
        OneNotePage page,
        string? objectId,
        string sourceTag) {
        foreach (var outline in page.Outlines) {
            foreach (var child in EnumerateSubtree(outline.Children)) {
                if (child is OneNoteImage img && MatchesImage(img, objectId, sourceTag)) {
                    return (outline, img);
                }
            }
        }
        foreach (var child in EnumerateSubtree(page.DirectContent)) {
            if (child is OneNoteImage img && MatchesImage(img, objectId, sourceTag)) {
                return (null, img);
            }
        }
        return null;
    }

    // Images Nox uploads carry `nox:<element id>` as their source path. Before the
    // rename it was `itonox:<element id>`; match those too so they are updated in place.
    private const string SourcePrefix = "nox:";
    private const string LegacySourcePrefix = "itonox:";

    private static bool MatchesImage(OneNoteImage img, string? objectId, string sourceTag) {
        if (!string.IsNullOrWhiteSpace(objectId) &&
            string.Equals(img.Id?.ToString(), objectId, StringComparison.OrdinalIgnoreCase)) {
            return true;
        }
        return string.Equals(img.SourcePath, sourceTag, StringComparison.Ordinal) ||
            string.Equals(
                img.SourcePath,
                LegacySourcePrefix + sourceTag.Substring(SourcePrefix.Length),
                StringComparison.Ordinal);
    }

    private static IEnumerable<OneNoteElement> EnumerateElements(OneNotePage page) {
        foreach (var el in EnumerateSubtree(page.Outlines)) yield return el;
        foreach (var el in EnumerateSubtree(page.DirectContent)) yield return el;
    }

    private static IEnumerable<OneNoteElement> EnumerateSubtree(IEnumerable<OneNoteElement> roots) {
        var stack = new Stack<OneNoteElement>(roots.Reverse());
        while (stack.Count > 0) {
            var current = stack.Pop();
            yield return current;
            switch (current) {
                case OneNoteOutline outline:
                    for (var i = outline.Children.Count - 1; i >= 0; i--) stack.Push(outline.Children[i]);
                    break;
                case OneNoteParagraph paragraph:
                    for (var i = paragraph.Children.Count - 1; i >= 0; i--) stack.Push(paragraph.Children[i]);
                    break;
                case OneNoteTable table:
                    for (var r = table.Rows.Count - 1; r >= 0; r--) {
                        var row = table.Rows[r];
                        for (var c = row.Cells.Count - 1; c >= 0; c--) {
                            var cell = row.Cells[c];
                            for (var k = cell.Content.Count - 1; k >= 0; k--) stack.Push(cell.Content[k]);
                        }
                    }
                    break;
            }
        }
    }

    private static bool HasValidImageSignature(byte[] data, string extension) {
        if (extension == "png") {
            return data.Length >= 8 &&
                data[0] == 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47 &&
                data[4] == 0x0D && data[5] == 0x0A && data[6] == 0x1A && data[7] == 0x0A;
        }
        if (extension == "jpg") {
            return data.Length >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF;
        }
        return false;
    }

    private static void RequireValidBoxText(string text) {
        if (string.IsNullOrWhiteSpace(text) || text.Length > 256 * 1024) {
            throw new InvalidOperationException("Enter nonempty text.");
        }
        foreach (var ch in text) {
            if (ch == '\n' || ch == '\r' || ch == '\t') continue;
            if (ch <= 0x1f || (ch >= 0x7f && ch <= 0x9f) || ch == 0x2028 || ch == 0x2029 || ch == 0xfffe || ch == 0xffff) {
                throw new InvalidOperationException("Text contains unsupported control characters.");
            }
        }
    }

    private static List<OneNoteParagraph> BuildPlainParagraphs(string text, double? fontSizePt) {
        var result = new List<OneNoteParagraph>();
        var normalized = NormalizeLineBreaks(text);
        foreach (var line in normalized.Split('\n')) {
            var run = new OneNoteTextRun { Text = line };
            run.Style.LanguageId = 0x0409;
            if (fontSizePt.HasValue) run.Style.FontSize = fontSizePt.Value;
            var p = new OneNoteParagraph();
            p.Runs.Add(run);
            result.Add(p);
        }
        return result;
    }

    private static List<OneNoteParagraph> BuildMarkdownParagraphs(string markdown, double? baseFontSizePt) {
        var result = new List<OneNoteParagraph>();
        var lines = NormalizeLineBreaks(markdown).Split('\n');
        var inCodeFence = false;

        foreach (var rawLine in lines) {
            var trimmed = rawLine.Trim();
            if (trimmed.StartsWith("```", StringComparison.Ordinal)) {
                inCodeFence = !inCodeFence;
                continue;
            }

            if (inCodeFence) {
                var codeRun = new OneNoteTextRun { Text = rawLine };
                codeRun.Style.LanguageId = 0x0409;
                codeRun.Style.FontFamily = "Consolas";
                codeRun.Style.FontSize = baseFontSizePt ?? 10.5;
                var codeP = new OneNoteParagraph();
                codeP.Runs.Add(codeRun);
                result.Add(codeP);
                continue;
            }

            if (string.IsNullOrWhiteSpace(rawLine)) {
                // Keep blank lines as spacing only between paragraphs
                if (result.Count > 0) {
                    var emptyP = new OneNoteParagraph();
                    var emptyRun = new OneNoteTextRun { Text = "" };
                    emptyRun.Style.LanguageId = 0x0409;
                    emptyP.Runs.Add(emptyRun);
                    result.Add(emptyP);
                }
                continue;
            }

            // Headings: # .. ######
            var headingLevel = 0;
            while (headingLevel < 6 && headingLevel < trimmed.Length && trimmed[headingLevel] == '#') {
                headingLevel++;
            }
            if (headingLevel > 0 && headingLevel < trimmed.Length && trimmed[headingLevel] == ' ') {
                var headingText = trimmed[(headingLevel + 1)..].Trim();
                var headingPt = headingLevel switch {
                    1 => 20.0,
                    2 => 16.0,
                    3 => 14.0,
                    4 => 12.0,
                    _ => 11.0,
                };
                var hp = new OneNoteParagraph();
                hp.Style.StyleId = $"h{headingLevel}";
                foreach (var run in ParseInlineMarkdownRuns(headingText, headingPt, forceBold: headingLevel <= 4)) {
                    hp.Runs.Add(run);
                }
                result.Add(hp);
                continue;
            }

            // Lists: leading spaces + (- | * | + | 1. | 1))
            var indentSpaces = 0;
            while (indentSpaces < rawLine.Length && (rawLine[indentSpaces] == ' ' || rawLine[indentSpaces] == '\t')) {
                indentSpaces += rawLine[indentSpaces] == '\t' ? 4 : 1;
            }
            var rest = rawLine.TrimStart(' ', '\t');
            var level = Math.Min(OneNoteListInfo.MaxLevel, indentSpaces / 2);

            if (rest.Length >= 2 && (rest[0] == '-' || rest[0] == '*' || rest[0] == '+') && rest[1] == ' ') {
                var lp = new OneNoteParagraph {
                    List = new OneNoteListInfo { Ordered = false, Level = level },
                };
                foreach (var run in ParseInlineMarkdownRuns(rest[2..], baseFontSizePt, forceBold: false)) {
                    lp.Runs.Add(run);
                }
                result.Add(lp);
                continue;
            }

            var digitEnd = 0;
            while (digitEnd < rest.Length && char.IsAsciiDigit(rest[digitEnd])) digitEnd++;
            if (digitEnd > 0 && digitEnd + 1 < rest.Length &&
                (rest[digitEnd] == '.' || rest[digitEnd] == ')') && rest[digitEnd + 1] == ' ') {
                var lp = new OneNoteParagraph {
                    List = new OneNoteListInfo { Ordered = true, Level = level },
                };
                foreach (var run in ParseInlineMarkdownRuns(rest[(digitEnd + 2)..], baseFontSizePt, forceBold: false)) {
                    lp.Runs.Add(run);
                }
                result.Add(lp);
                continue;
            }

            // Blockquote: > text
            if (rest.StartsWith("> ", StringComparison.Ordinal)) {
                var qp = new OneNoteParagraph();
                foreach (var run in ParseInlineMarkdownRuns(rest[2..], baseFontSizePt, forceBold: false)) {
                    run.Style.Italic = true;
                    qp.Runs.Add(run);
                }
                result.Add(qp);
                continue;
            }

            // Normal paragraph with inline markdown runs
            var p = new OneNoteParagraph();
            foreach (var run in ParseInlineMarkdownRuns(rest, baseFontSizePt, forceBold: false)) {
                p.Runs.Add(run);
            }
            result.Add(p);
        }

        // Trim trailing empty spacer paragraphs
        while (result.Count > 1 && result[^1].Runs.All(r => string.IsNullOrEmpty(r.Text))) {
            result.RemoveAt(result.Count - 1);
        }
        return result;
    }

    private static List<OneNoteTextRun> ParseInlineMarkdownRuns(string text, double? fontSizePt, bool forceBold) {
        var runs = new List<OneNoteTextRun>();
        var plain = new System.Text.StringBuilder();

        void FlushPlain() {
            if (plain.Length == 0) return;
            var r = MakeRun(plain.ToString(), fontSizePt, bold: forceBold);
            runs.Add(r);
            plain.Clear();
        }

        var i = 0;
        while (i < text.Length) {
            // Escaped character
            if (text[i] == '\\' && i + 1 < text.Length) {
                plain.Append(text[i + 1]);
                i += 2;
                continue;
            }

            // Markdown link: [label](url)
            if (text[i] == '[') {
                var closeBracket = text.IndexOf(']', i + 1);
                if (closeBracket > i + 1 && closeBracket + 1 < text.Length && text[closeBracket + 1] == '(') {
                    var closeParen = text.IndexOf(')', closeBracket + 2);
                    if (closeParen > closeBracket + 2) {
                        var label = text[(i + 1)..closeBracket];
                        var url = text[(closeBracket + 2)..closeParen].Trim();
                        if (url.StartsWith('<') && url.EndsWith('>') && url.Length > 2) {
                            url = url[1..^1];
                        }
                        if (url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
                            url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                            url.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase) ||
                            url.StartsWith("onenote:", StringComparison.OrdinalIgnoreCase)) {
                            FlushPlain();
                            var linkRun = MakeRun(label, fontSizePt, bold: forceBold);
                            linkRun.Hyperlink = url;
                            runs.Add(linkRun);
                            i = closeParen + 1;
                            continue;
                        }
                    }
                }
            }

            // Inline code: `code`
            if (text[i] == '`') {
                var end = text.IndexOf('`', i + 1);
                if (end > i + 1) {
                    FlushPlain();
                    var codeRun = MakeRun(text[(i + 1)..end], fontSizePt, bold: forceBold);
                    codeRun.Style.FontFamily = "Consolas";
                    runs.Add(codeRun);
                    i = end + 1;
                    continue;
                }
            }

            // Bold + italic: ***text***
            if (i + 2 < text.Length && text[i] == '*' && text[i + 1] == '*' && text[i + 2] == '*') {
                var end = text.IndexOf("***", i + 3, StringComparison.Ordinal);
                if (end > i + 3) {
                    FlushPlain();
                    runs.Add(MakeRun(text[(i + 3)..end], fontSizePt, bold: true, italic: true));
                    i = end + 3;
                    continue;
                }
            }

            // Bold: **text**
            if (i + 1 < text.Length && text[i] == '*' && text[i + 1] == '*') {
                var end = text.IndexOf("**", i + 2, StringComparison.Ordinal);
                if (end > i + 2) {
                    FlushPlain();
                    runs.Add(MakeRun(text[(i + 2)..end], fontSizePt, bold: true));
                    i = end + 2;
                    continue;
                }
            }

            // Strikethrough: ~~text~~
            if (i + 1 < text.Length && text[i] == '~' && text[i + 1] == '~') {
                var end = text.IndexOf("~~", i + 2, StringComparison.Ordinal);
                if (end > i + 2) {
                    FlushPlain();
                    runs.Add(MakeRun(text[(i + 2)..end], fontSizePt, bold: forceBold, strikethrough: true));
                    i = end + 2;
                    continue;
                }
            }

            // Italic: *text*
            if (text[i] == '*') {
                var end = text.IndexOf('*', i + 1);
                if (end > i + 1) {
                    FlushPlain();
                    runs.Add(MakeRun(text[(i + 1)..end], fontSizePt, bold: forceBold, italic: true));
                    i = end + 1;
                    continue;
                }
            }

            plain.Append(text[i]);
            i++;
        }

        FlushPlain();
        if (runs.Count == 0) {
            runs.Add(MakeRun(text, fontSizePt, bold: forceBold));
        }
        return runs;
    }

    private static OneNoteTextRun MakeRun(
        string text,
        double? fontSizePt,
        bool bold = false,
        bool italic = false,
        bool strikethrough = false) {
        var run = new OneNoteTextRun { Text = text };
        run.Style.LanguageId = 0x0409;
        if (fontSizePt.HasValue) run.Style.FontSize = fontSizePt.Value;
        if (bold) run.Style.Bold = true;
        if (italic) run.Style.Italic = true;
        if (strikethrough) run.Style.Strikethrough = true;
        return run;
    }

    private static void RequireValidText(string text) {
        if (string.IsNullOrEmpty(text) || text.Length > 256 * 1024) {
            throw new InvalidOperationException("Enter a nonempty plain-text paragraph on one line.");
        }
        foreach (var ch in text) {
            if (ch <= 0x1f || (ch >= 0x7f && ch <= 0x9f) || ch == 0x2028 || ch == 0x2029 || ch == 0xfffe || ch == 0xffff) {
                throw new InvalidOperationException("Enter a nonempty plain-text paragraph on one line.");
            }
        }
    }

    private static string NormalizeLineBreaks(string value) =>
        value.Replace("\r\n", "\n").Replace('\r', '\n').Replace('\u000b', '\n').Replace('\u2028', '\n').Replace('\u2029', '\n');

    private static void FixCachedPageMetadataIds(byte[] bytes) {
        using var ms = new MemoryStream(bytes, writable: false);
        var store = OneNoteRevisionStoreReader.Read(ms);
        foreach (var obj in store.Objects) {
            if (obj.Jcid.Value != 0x60008U || obj.PropertySet == null) continue;
            var spaceProp = obj.PropertySet.Properties.FirstOrDefault(p => p.RawPropertyId == 0x2c001d63U);
            var metaProp = obj.PropertySet.Properties.FirstOrDefault(p => p.RawPropertyId == 0x24003442U);
            if (spaceProp == null || metaProp == null) continue;
            var spaces = spaceProp.ReferencedIds;
            var metas = metaProp.ReferencedIds;
            var count = Math.Min(spaces.Count, metas.Count);
            for (var i = 0; i < count; i++) {
                var pageSpaceId = spaces[i];
                var metaId = metas[i];
                if (pageSpaceId.Value != metaId.Value) continue;
                var expectedGuid = XorGuid(pageSpaceId.Identifier, CachedPageMetadataXorGuid);
                if (metaId.Identifier == expectedGuid) continue;
                var oldBytes = metaId.Identifier.ToByteArray();
                var newBytes = expectedGuid.ToByteArray();
                var offset = FindSingleOccurrence(bytes, oldBytes);
                if (offset >= 0) {
                    Buffer.BlockCopy(newBytes, 0, bytes, offset, 16);
                }
            }
        }
    }

    private static Guid XorGuid(Guid left, Guid right) {
        var a = left.ToByteArray();
        var b = right.ToByteArray();
        for (var i = 0; i < 16; i++) a[i] ^= b[i];
        return new Guid(a);
    }

    private static int FindSingleOccurrence(byte[] haystack, byte[] needle) {
        var span = haystack.AsSpan();
        var first = span.IndexOf(needle);
        if (first < 0) return -1;
        var second = span.Slice(first + 1).IndexOf(needle);
        return second < 0 ? first : -1;
    }

    private static bool ApproxEqual(double? actual, double expected) =>
        actual.HasValue && Math.Abs((float)actual.Value - (float)expected) < 1e-4f;
}
