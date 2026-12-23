<?php

namespace App\Support\Slides;

use DOMDocument;
use DOMElement;
use DOMXPath;
use RuntimeException;
use ZipArchive;

/**
 * Opens a PowerPoint file (.pptx, Office Open XML) as a MegaWerk presentation: slides, their
 * backgrounds, text boxes and placeholders (positions and text styles inherited from the layout and
 * master, as PowerPoint does), shapes, lines and arrows, pictures, groups (flattened), speaker notes and
 * skipped slides. Rich text keeps bold, italic, underline, strikethrough, colours, fonts, sizes, links,
 * alignment and bullets. Tables, charts and SmartArt are counted and left out.
 */
class PptxImporter
{
    private const W = 960;

    private const H = 540;

    private const MAX_PART = 30 * 1024 * 1024;

    private const MAX_IMAGE = 20 * 1024 * 1024;

    private const NS = [
        'a' => 'http://schemas.openxmlformats.org/drawingml/2006/main',
        'p' => 'http://schemas.openxmlformats.org/presentationml/2006/main',
        'r' => 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    ];

    private const SHAPES = [
        'rect' => 'rect', 'roundRect' => 'roundRect', 'snipRoundRect' => 'roundRect', 'round2SameRect' => 'roundRect', 'ellipse' => 'ellipse',
        'triangle' => 'triangle', 'rtTriangle' => 'rightTriangle', 'diamond' => 'diamond', 'parallelogram' => 'parallelogram',
        'trapezoid' => 'trapezoid', 'pentagon' => 'pentagon', 'hexagon' => 'hexagon', 'octagon' => 'octagon', 'star5' => 'star',
        'star4' => 'star', 'star6' => 'star', 'rightArrow' => 'arrowRight', 'leftArrow' => 'arrowLeft', 'upArrow' => 'arrowUp',
        'downArrow' => 'arrowDown', 'chevron' => 'chevron', 'homePlate' => 'chevron', 'plus' => 'plus', 'mathPlus' => 'plus',
        'heart' => 'heart', 'wedgeRectCallout' => 'callout', 'wedgeRoundRectCallout' => 'callout', 'cloudCallout' => 'callout',
    ];

    private ZipArchive $zip;

    /** EMU → slide units, and the offset that centres a slide of another shape. */
    private float $scale;

    private float $dx;

    private float $dy;

    /** @var array<string, string> scheme colour name → #rrggbb */
    private array $colors = [];

    /** @var array{major: string, minor: string} */
    private array $fonts = ['major' => 'Arial', 'minor' => 'Arial'];

    private int $sequence = 0;

    /** Things that couldn't come along (tables, charts, unsupported images). */
    private int $skipped = 0;

    /** @var callable(string, string, string): ?string */
    private $storeImage;

    /**
     * @param  callable(string $name, string $bytes, string $mime): ?string  $storeImage  keeps a picture and returns its address
     * @return array{content: array, skipped: int}
     */
    public function import(string $path, callable $storeImage): array
    {
        $this->zip = new ZipArchive;
        if ($this->zip->open($path) !== true) {
            throw new RuntimeException('Not a PowerPoint file.');
        }
        $this->storeImage = $storeImage;

        try {
            $presentation = $this->xml('ppt/presentation.xml') ?? throw new RuntimeException('Not a PowerPoint file.');
            $size = $this->first($presentation, '//p:sldSz');
            $cx = (float) ($size?->getAttribute('cx') ?: 12192000);
            $cy = (float) ($size?->getAttribute('cy') ?: 6858000);
            $this->scale = min(self::W / $cx, self::H / $cy);
            $this->dx = (self::W - $cx * $this->scale) / 2;
            $this->dy = (self::H - $cy * $this->scale) / 2;
            $rels = $this->rels('ppt/presentation.xml');

            $slides = [];
            foreach ($presentation->query('//p:sldIdLst/p:sldId') as $id) {
                $target = $rels[$id->getAttributeNS(self::NS['r'], 'id')]['target'] ?? null;
                if ($target && count($slides) < 1000 && ($slide = $this->slide($target))) {
                    $slides[] = $slide;
                }
            }
        } finally {
            $this->zip->close();
        }

        return [
            'content' => ['type' => 'presentation', 'theme' => 'paper', 'slides' => $slides ?: [self::emptySlide('slide1')]],
            'skipped' => $this->skipped,
        ];
    }

    private static function emptySlide(string $id): array
    {
        return ['id' => $id, 'layout' => 'blank', 'background' => null, 'hidden' => false, 'transition' => 'none', 'notes' => null, 'elements' => []];
    }

    private function slide(string $part): ?array
    {
        $slide = $this->xml($part);
        if (! $slide) {
            return null;
        }
        $rels = $this->rels($part);
        $layoutPart = collect($rels)->firstWhere('type', 'slideLayout')['target'] ?? null;
        $layout = $layoutPart ? $this->xml($layoutPart) : null;
        $masterPart = $layoutPart ? (collect($this->rels($layoutPart))->firstWhere('type', 'slideMaster')['target'] ?? null) : null;
        $master = $masterPart ? $this->xml($masterPart) : null;
        if ($masterPart) {
            $this->theme($masterPart);
        }

        $context = ['layout' => $layout, 'master' => $master, 'rels' => $rels];
        $elements = [];
        $tree = $this->first($slide, '/p:sld/p:cSld/p:spTree');
        if ($tree) {
            $this->tree($slide, $tree, [1.0, 0.0, 1.0, 0.0], $context, $elements);
        }

        $notesPart = collect($rels)->firstWhere('type', 'notesSlide')['target'] ?? null;
        $notes = null;
        if ($notesPart && ($notesXml = $this->xml($notesPart))) {
            $body = $this->first($notesXml, '//p:sp[p:nvSpPr/p:nvPr/p:ph[@type="body"]]/p:txBody');
            $notes = $body ? $this->text($notesXml, $body, $context, null) : null;
        }

        $background = $this->background($slide) ?? ($layout ? $this->background($layout) : null) ?? ($master ? $this->background($master) : null);
        $root = $slide->document->documentElement;

        return [
            'id' => $this->id('slide'),
            'layout' => 'blank',
            'background' => $background,
            'hidden' => $root->getAttribute('show') === '0',
            'transition' => $this->first($slide, '/p:sld/p:transition') ? 'fade' : 'none',
            'notes' => $notes,
            'elements' => array_slice($elements, 0, 500),
        ];
    }

    /**
     * Walks a shape tree; groups are flattened through their child coordinate space.
     *
     * @param  array{0: float, 1: float, 2: float, 3: float}  $transform  x' = a·x + b, y' = c·y + d (in EMU)
     */
    private function tree(DOMXPath $xpath, DOMElement $tree, array $transform, array $context, array &$elements): void
    {
        foreach ($tree->childNodes as $node) {
            if (! $node instanceof DOMElement) {
                continue;
            }
            match ($node->localName) {
                'sp' => $this->shape($xpath, $node, $transform, $context, $elements),
                'cxnSp' => $this->line($xpath, $node, $transform, $elements),
                'pic' => $this->picture($xpath, $node, $transform, $context, $elements),
                'grpSp' => $this->group($xpath, $node, $transform, $context, $elements),
                'graphicFrame' => $this->skipped++,
                default => null,
            };
        }
    }

    private function group(DOMXPath $xpath, DOMElement $group, array $transform, array $context, array &$elements): void
    {
        $xfrm = $this->first($xpath, 'p:grpSpPr/a:xfrm', $group);
        $off = $this->first($xpath, 'a:off', $xfrm);
        $ext = $this->first($xpath, 'a:ext', $xfrm);
        $chOff = $this->first($xpath, 'a:chOff', $xfrm);
        $chExt = $this->first($xpath, 'a:chExt', $xfrm);
        $inner = $transform;
        if ($off && $ext && $chOff && $chExt && (float) $chExt->getAttribute('cx') > 0 && (float) $chExt->getAttribute('cy') > 0) {
            $sx = (float) $ext->getAttribute('cx') / (float) $chExt->getAttribute('cx');
            $sy = (float) $ext->getAttribute('cy') / (float) $chExt->getAttribute('cy');
            // Child → group: X = off + (x − chOff)·s; then the outer transform.
            $a = $sx;
            $b = (float) $off->getAttribute('x') - (float) $chOff->getAttribute('x') * $sx;
            $c = $sy;
            $d = (float) $off->getAttribute('y') - (float) $chOff->getAttribute('y') * $sy;
            $inner = [$transform[0] * $a, $transform[0] * $b + $transform[1], $transform[2] * $c, $transform[2] * $d + $transform[3]];
        }
        $this->tree($xpath, $group, $inner, $context, $elements);
    }

    /** @return array{x: float, y: float, w: float, h: float, rot: float, flipH: bool, flipV: bool}|null */
    private function box(DOMXPath $xpath, ?DOMElement $xfrm, array $transform): ?array
    {
        $off = $xfrm ? $this->first($xpath, 'a:off', $xfrm) : null;
        $ext = $xfrm ? $this->first($xpath, 'a:ext', $xfrm) : null;
        if (! $off || ! $ext) {
            return null;
        }
        [$a, $b, $c, $d] = $transform;
        $x = $a * (float) $off->getAttribute('x') + $b;
        $y = $c * (float) $off->getAttribute('y') + $d;

        return [
            'x' => round($x * $this->scale + $this->dx),
            'y' => round($y * $this->scale + $this->dy),
            'w' => max(1, round($a * (float) $ext->getAttribute('cx') * $this->scale)),
            'h' => max(1, round($c * (float) $ext->getAttribute('cy') * $this->scale)),
            'rot' => fmod(((float) $xfrm->getAttribute('rot')) / 60000 + 360, 360),
            'flipH' => $xfrm->getAttribute('flipH') === '1',
            'flipV' => $xfrm->getAttribute('flipV') === '1',
        ];
    }

    private function shape(DOMXPath $xpath, DOMElement $sp, array $transform, array $context, array &$elements): void
    {
        $ph = $this->first($xpath, 'p:nvSpPr/p:nvPr/p:ph', $sp);
        $inherited = $ph ? $this->placeholder($ph, $context) : [];
        $xfrm = $this->first($xpath, 'p:spPr/a:xfrm', $sp) ?? ($inherited['xfrm'] ?? null);
        $box = $this->box($inherited['xpath'] ?? $xpath, $xfrm, $xfrm === ($inherited['xfrm'] ?? null) ? [1.0, 0.0, 1.0, 0.0] : $transform);
        if (! $box) {
            return;
        }
        $geometry = $this->first($xpath, 'p:spPr/a:prstGeom', $sp)?->getAttribute('prst') ?? 'rect';
        if (in_array($geometry, ['line', 'straightConnector1'], true)) {
            $this->line($xpath, $sp, $transform, $elements);

            return;
        }

        $role = $ph ? match ($ph->getAttribute('type')) {
            'title', 'ctrTitle' => 'title',
            'subTitle' => 'subtitle',
            'sldNum', 'dt', 'ftr' => 'footer',
            default => 'body',
        } : null;
        if ($role === 'footer') {
            return;
        }
        $fill = $this->fill($xpath, $sp);
        $stroke = $this->stroke($xpath, $sp);
        $textBox = $ph || $this->first($xpath, 'p:nvSpPr/p:cNvSpPr', $sp)?->getAttribute('txBox') === '1' || ($geometry === 'rect' && ! $fill['color'] && ! $stroke['color']);
        $body = $this->first($xpath, 'p:txBody', $sp);
        $defaults = $this->textDefaults($role, $context);
        $doc = $body ? $this->text($xpath, $body, $context, $role) : null;
        if ($textBox && ! $doc && ! $ph) {
            return;
        }
        $anchor = $this->first($xpath, 'a:bodyPr', $body)?->getAttribute('anchor') ?: ($inherited['anchor'] ?? null);

        $elements[] = array_filter([
            'id' => $this->id('el'),
            'kind' => $textBox ? 'text' : 'shape',
            'role' => in_array($role, ['title', 'subtitle'], true) ? $role : ($role === 'body' ? 'body' : null),
            'shape' => $textBox ? null : (self::SHAPES[$geometry] ?? 'rect'),
            'x' => $box['x'], 'y' => $box['y'], 'w' => $box['w'], 'h' => $box['h'], 'rot' => $box['rot'], 'z' => count($elements) + 1,
            'fill' => $fill['color'],
            'stroke' => $stroke['color'],
            'strokeWidth' => $stroke['color'] ? $stroke['width'] : null,
            'flipX' => $box['flipH'] ?: null,
            'flipY' => $box['flipV'] ?: null,
            'text' => [
                'size' => $defaults['size'],
                'align' => $defaults['align'] ?? ($textBox ? 'left' : 'center'),
                'valign' => match ($anchor) {
                    'ctr' => 'middle',
                    'b' => 'bottom',
                    't' => 'top',
                    default => $role === 'title' ? 'middle' : ($textBox ? 'top' : 'middle'),
                },
                'color' => $defaults['color'],
                'font' => $defaults['font'],
            ],
            'doc' => $doc,
        ], fn ($value) => $value !== null);
    }

    private function line(DOMXPath $xpath, DOMElement $node, array $transform, array &$elements): void
    {
        $box = $this->box($xpath, $this->first($xpath, 'p:spPr/a:xfrm', $node), $transform);
        if (! $box) {
            return;
        }
        $ln = $this->first($xpath, 'p:spPr/a:ln', $node);
        $stroke = $this->stroke($xpath, $node);
        $x1 = $box['flipH'] ? $box['x'] + $box['w'] : $box['x'];
        $y1 = $box['flipV'] ? $box['y'] + $box['h'] : $box['y'];
        $arrow = fn (string $end) => ($type = $this->first($xpath, "a:{$end}", $ln)?->getAttribute('type')) && $type !== 'none';
        $elements[] = [
            'id' => $this->id('el'),
            'kind' => 'line',
            'x' => $x1,
            'y' => $y1,
            'w' => ($box['flipH'] ? $box['x'] : $box['x'] + $box['w']) - $x1,
            'h' => ($box['flipV'] ? $box['y'] : $box['y'] + $box['h']) - $y1,
            'rot' => 0,
            'z' => count($elements) + 1,
            'stroke' => $stroke['color'] ?? '#000000',
            'strokeWidth' => $stroke['width'],
            'arrowStart' => $ln ? $arrow('headEnd') : false,
            'arrowEnd' => $ln ? $arrow('tailEnd') : false,
        ];
    }

    private function picture(DOMXPath $xpath, DOMElement $pic, array $transform, array $context, array &$elements): void
    {
        $box = $this->box($xpath, $this->first($xpath, 'p:spPr/a:xfrm', $pic), $transform);
        $embed = $this->first($xpath, 'p:blipFill/a:blip', $pic)?->getAttributeNS(self::NS['r'], 'embed');
        $target = $embed ? ($context['rels'][$embed]['target'] ?? null) : null;
        $mime = match (strtolower(pathinfo((string) $target, PATHINFO_EXTENSION))) {
            'png' => 'image/png',
            'jpg', 'jpeg' => 'image/jpeg',
            'gif' => 'image/gif',
            'webp' => 'image/webp',
            default => null,
        };
        $stat = $target ? $this->zip->statName($target) : false;
        if (! $box || ! $mime || ! $stat || $stat['size'] > self::MAX_IMAGE) {
            $this->skipped++;

            return;
        }
        $src = ($this->storeImage)(basename($target), (string) $this->zip->getFromName($target), $mime);
        if (! $src) {
            $this->skipped++;

            return;
        }
        $elements[] = array_filter([
            'id' => $this->id('el'),
            'kind' => 'image',
            'x' => $box['x'], 'y' => $box['y'], 'w' => $box['w'], 'h' => $box['h'], 'rot' => $box['rot'], 'z' => count($elements) + 1,
            'src' => $src,
            'alt' => $this->first($xpath, 'p:nvPicPr/p:cNvPr', $pic)?->getAttribute('descr') ?: null,
            'flipX' => $box['flipH'] ?: null,
            'flipY' => $box['flipV'] ?: null,
        ], fn ($value) => $value !== null);
    }

    /** A placeholder's position and anchor from the layout (matched by index, then type) or else the master (by type). */
    private function placeholder(DOMElement $ph, array $context): array
    {
        $type = $ph->getAttribute('type') ?: 'body';
        $idx = $ph->getAttribute('idx');
        $kinds = in_array($type, ['title', 'ctrTitle'], true) ? ['title', 'ctrTitle'] : [$type, 'body', 'obj'];
        foreach (['layout', 'master'] as $level) {
            $xpath = $context[$level] ?? null;
            if (! $xpath) {
                continue;
            }
            $match = ($idx !== '' && $level === 'layout' ? $this->first($xpath, "//p:sp[p:nvSpPr/p:nvPr/p:ph[@idx='{$idx}']]") : null)
                ?? collect($kinds)->map(fn ($kind) => $this->first($xpath, "//p:sp[p:nvSpPr/p:nvPr/p:ph[@type='{$kind}']]"))->filter()->first()
                ?? ($type === 'body' ? $this->first($xpath, '//p:sp[p:nvSpPr/p:nvPr/p:ph[not(@type)]]') : null);
            $xfrm = $match ? $this->first($xpath, 'p:spPr/a:xfrm', $match) : null;
            if ($xfrm) {
                return ['xpath' => $xpath, 'xfrm' => $xfrm, 'anchor' => $this->first($xpath, 'p:txBody/a:bodyPr', $match)?->getAttribute('anchor') ?: null];
            }
        }

        return [];
    }

    /** A box's default text size, alignment, colour and font: from the master's text styles for placeholders. */
    private function textDefaults(?string $role, array $context): array
    {
        $style = match ($role) {
            'title' => 'titleStyle',
            'subtitle', 'body' => 'bodyStyle',
            default => 'otherStyle',
        };
        $master = $context['master'] ?? null;
        $level = $master ? $this->first($master, "//p:txStyles/p:{$style}/a:lvl1pPr") : null;
        $run = $level ? $this->first($master, 'a:defRPr', $level) : null;
        $size = $run?->getAttribute('sz') ? (float) $run->getAttribute('sz') / 100 : ($role === 'title' ? 44 : 18);

        return [
            'size' => $this->points($size),
            'align' => $level ? $this->align($level->getAttribute('algn')) : null,
            'color' => $run ? $this->color($master, $run) : null,
            'font' => $run ? $this->font($this->first($master, 'a:latin', $run)?->getAttribute('typeface')) : null,
        ];
    }

    /** Text → the editor's rich-text JSON, with lists for bulleted paragraphs. */
    private function text(DOMXPath $xpath, DOMElement $body, array $context, ?string $role): ?array
    {
        $blocks = [];
        $list = null;
        $master = $context['master'] ?? null;
        foreach ($xpath->query('a:p', $body) as $p) {
            $pPr = $this->first($xpath, 'a:pPr', $p);
            $level = min(4, (int) $pPr?->getAttribute('lvl'));
            $inherited = $role === 'body' && $master ? $this->first($master, '//p:txStyles/p:bodyStyle/a:lvl'.($level + 1).'pPr') : null;
            $bullet = match (true) {
                (bool) ($pPr && $this->first($xpath, 'a:buNone', $pPr)) => null,
                (bool) ($pPr && $this->first($xpath, 'a:buAutoNum', $pPr)) => 'orderedList',
                (bool) ($pPr && $this->first($xpath, 'a:buChar', $pPr)) => 'bulletList',
                (bool) ($inherited && $this->first($master, 'a:buAutoNum', $inherited)) => 'orderedList',
                (bool) ($inherited && $this->first($master, 'a:buChar', $inherited)) => 'bulletList',
                default => null,
            };
            $paragraph = ['type' => 'paragraph'];
            if ($align = $this->align($pPr?->getAttribute('algn'))) {
                $paragraph['attrs'] = ['textAlign' => $align];
            }
            $content = [];
            foreach ($p->childNodes as $run) {
                if (! $run instanceof DOMElement) {
                    continue;
                }
                if ($run->localName === 'br') {
                    $content[] = ['type' => 'hardBreak'];
                } elseif (in_array($run->localName, ['r', 'fld'], true)) {
                    $text = $this->first($xpath, 'a:t', $run)?->textContent ?? '';
                    if ($text !== '') {
                        $content[] = array_filter(['type' => 'text', 'text' => $text, 'marks' => $this->marks($xpath, $this->first($xpath, 'a:rPr', $run), $context) ?: null]);
                    }
                }
            }
            if ($content) {
                $paragraph['content'] = $content;
            }

            if (! $bullet) {
                $list = null;
                $blocks[] = $paragraph;

                continue;
            }
            $item = ['type' => 'listItem', 'content' => [$paragraph]];
            if ($list === null || $blocks[array_key_last($blocks)]['type'] !== $bullet) {
                $blocks[] = ['type' => $bullet, 'content' => []];
                $list = true;
            }
            $this->appendItem($blocks[array_key_last($blocks)], $item, $level, $bullet);
        }

        $hasText = collect($blocks)->contains(fn ($block) => str_contains(json_encode($block), '"text":'));

        return $hasText ? ['type' => 'doc', 'content' => $blocks] : null;
    }

    /** Puts a list item at its indent level, inside the previous item's own list for deeper levels. */
    private function appendItem(array &$list, array $item, int $level, string $type): void
    {
        if ($level === 0 || ! $list['content']) {
            $list['content'][] = $item;

            return;
        }
        $last = &$list['content'][array_key_last($list['content'])];
        $nested = end($last['content']);
        if (! $nested || ! in_array($nested['type'], ['bulletList', 'orderedList'], true)) {
            $last['content'][] = ['type' => $type, 'content' => []];
        }
        $this->appendItem($last['content'][array_key_last($last['content'])], $item, $level - 1, $type);
    }

    private function marks(DOMXPath $xpath, ?DOMElement $rPr, array $context): array
    {
        if (! $rPr) {
            return [];
        }
        $marks = [];
        if ($rPr->getAttribute('b') === '1') {
            $marks[] = ['type' => 'bold'];
        }
        if ($rPr->getAttribute('i') === '1') {
            $marks[] = ['type' => 'italic'];
        }
        if (! in_array($rPr->getAttribute('u'), ['', 'none'], true)) {
            $marks[] = ['type' => 'underline'];
        }
        if (! in_array($rPr->getAttribute('strike'), ['', 'noStrike'], true)) {
            $marks[] = ['type' => 'strike'];
        }
        $baseline = (int) $rPr->getAttribute('baseline');
        if ($baseline > 0) {
            $marks[] = ['type' => 'superscript'];
        } elseif ($baseline < 0) {
            $marks[] = ['type' => 'subscript'];
        }
        $link = $this->first($xpath, 'a:hlinkClick', $rPr)?->getAttributeNS(self::NS['r'], 'id');
        $href = $link ? ($context['rels'][$link]['target'] ?? null) : null;
        if ($href && preg_match('#^(https?:|mailto:)#i', $href)) {
            $marks[] = ['type' => 'link', 'attrs' => ['href' => $href, 'target' => '_blank']];
        }
        $style = array_filter([
            'color' => $this->color($xpath, $rPr),
            'fontFamily' => $this->font($this->first($xpath, 'a:latin', $rPr)?->getAttribute('typeface')),
            'fontSize' => $rPr->getAttribute('sz') ? $this->points((float) $rPr->getAttribute('sz') / 100).'pt' : null,
        ]);
        if ($style) {
            $marks[] = ['type' => 'textStyle', 'attrs' => $style];
        }
        $highlight = $this->first($xpath, 'a:highlight', $rPr);
        if ($highlight && ($color = $this->color($xpath, $highlight))) {
            $marks[] = ['type' => 'highlight', 'attrs' => ['color' => $color]];
        }

        return $marks;
    }

    /** Points on the PowerPoint slide → points on ours (720 points wide). */
    private function points(float $size): float
    {
        return round($size * 12700 * $this->scale * 0.75, 1);
    }

    private function align(?string $algn): ?string
    {
        return match ($algn) {
            'l' => 'left',
            'ctr' => 'center',
            'r' => 'right',
            'just', 'dist' => 'justify',
            default => null,
        };
    }

    /** @return array{color: ?string} */
    private function fill(DOMXPath $xpath, DOMElement $node): array
    {
        $spPr = $this->first($xpath, 'p:spPr', $node);
        if ($spPr && $this->first($xpath, 'a:noFill', $spPr)) {
            return ['color' => null];
        }
        $solid = $spPr ? $this->first($xpath, 'a:solidFill', $spPr) : null;
        if ($solid) {
            return ['color' => $this->color($xpath, $solid)];
        }
        // No fill of its own: the shape style's fill, when it has one.
        $ref = $this->first($xpath, 'p:style/a:fillRef', $node);

        return ['color' => $ref && (int) $ref->getAttribute('idx') > 0 ? $this->color($xpath, $ref) : null];
    }

    /** @return array{color: ?string, width: float} */
    private function stroke(DOMXPath $xpath, DOMElement $node): array
    {
        $ln = $this->first($xpath, 'p:spPr/a:ln', $node);
        $width = $ln?->getAttribute('w') ? max(1, round((float) $ln->getAttribute('w') * $this->scale, 1)) : 2;
        if ($ln && $this->first($xpath, 'a:noFill', $ln)) {
            return ['color' => null, 'width' => $width];
        }
        $solid = $ln ? $this->first($xpath, 'a:solidFill', $ln) : null;
        if ($solid) {
            return ['color' => $this->color($xpath, $solid), 'width' => $width];
        }
        $ref = $this->first($xpath, 'p:style/a:lnRef', $node);

        return ['color' => $ref && (int) $ref->getAttribute('idx') > 0 ? $this->color($xpath, $ref) : null, 'width' => $width];
    }

    private function background(DOMXPath $xpath): ?string
    {
        $fill = $this->first($xpath, '/*/p:cSld/p:bg/p:bgPr/a:solidFill');
        if ($fill) {
            return $this->color($xpath, $fill);
        }
        $ref = $this->first($xpath, '/*/p:cSld/p:bg/p:bgRef');

        return $ref ? $this->color($xpath, $ref) : null;
    }

    /** The colour inside an element: an RGB value, a theme colour or a system colour. */
    private function color(DOMXPath $xpath, DOMElement $parent): ?string
    {
        $node = $this->first($xpath, 'a:srgbClr|a:schemeClr|a:sysClr|a:solidFill/a:srgbClr|a:solidFill/a:schemeClr', $parent);
        if (! $node) {
            return null;
        }
        $value = match ($node->localName) {
            'srgbClr' => $node->getAttribute('val'),
            'sysClr' => $node->getAttribute('lastClr'),
            default => ltrim($this->colors[match ($node->getAttribute('val')) {
                'tx1' => 'dk1', 'bg1' => 'lt1', 'tx2' => 'dk2', 'bg2' => 'lt2',
                default => $node->getAttribute('val'),
            }] ?? '', '#'),
        };

        return preg_match('/^[0-9a-f]{6}$/i', (string) $value) ? '#'.strtolower($value) : null;
    }

    private function font(?string $typeface): ?string
    {
        if (! $typeface) {
            return null;
        }
        $face = match ($typeface) {
            '+mj-lt', '+mj-ea', '+mj-cs' => $this->fonts['major'],
            '+mn-lt', '+mn-ea', '+mn-cs' => $this->fonts['minor'],
            default => $typeface,
        };

        return preg_replace('/[^\pL\pN \-]/u', '', mb_substr($face, 0, 60)) ?: null;
    }

    /** The master's theme: its colour scheme and heading and body fonts. */
    private function theme(string $masterPart): void
    {
        $themePart = collect($this->rels($masterPart))->firstWhere('type', 'theme')['target'] ?? null;
        $theme = $themePart ? $this->xml($themePart) : null;
        if (! $theme) {
            return;
        }
        foreach ($theme->query('//a:clrScheme/*') as $entry) {
            $color = $this->first($theme, 'a:srgbClr', $entry)?->getAttribute('val') ?? $this->first($theme, 'a:sysClr', $entry)?->getAttribute('lastClr');
            if ($color) {
                $this->colors[$entry->localName] = '#'.$color;
            }
        }
        $this->fonts = [
            'major' => $this->first($theme, '//a:fontScheme/a:majorFont/a:latin')?->getAttribute('typeface') ?: 'Arial',
            'minor' => $this->first($theme, '//a:fontScheme/a:minorFont/a:latin')?->getAttribute('typeface') ?: 'Arial',
        ];
    }

    private function id(string $prefix): string
    {
        return $prefix.base_convert((string) (++$this->sequence), 10, 36).bin2hex(random_bytes(4));
    }

    private function xml(string $part): ?DOMXPath
    {
        $stat = $this->zip->statName($part);
        if (! $stat || $stat['size'] > self::MAX_PART) {
            return null;
        }
        $document = new DOMDocument;
        if (! @$document->loadXML((string) $this->zip->getFromName($part), LIBXML_NONET | LIBXML_COMPACT)) {
            return null;
        }
        $xpath = new DOMXPath($document);
        foreach (self::NS as $prefix => $uri) {
            $xpath->registerNamespace($prefix, $uri);
        }

        return $xpath;
    }

    /** @return array<string, array{type: string, target: string}> */
    private function rels(string $part): array
    {
        $dir = dirname($part);
        $xml = $this->xml($dir.'/_rels/'.basename($part).'.rels');
        if (! $xml) {
            return [];
        }
        $xml->registerNamespace('rel', 'http://schemas.openxmlformats.org/package/2006/relationships');
        $rels = [];
        foreach ($xml->query('//rel:Relationship') as $rel) {
            $target = $rel->getAttribute('Target');
            $rels[$rel->getAttribute('Id')] = [
                'type' => basename($rel->getAttribute('Type')),
                'target' => $rel->getAttribute('TargetMode') === 'External' ? $target : $this->resolve($dir, $target),
            ];
        }

        return $rels;
    }

    private function resolve(string $dir, string $target): string
    {
        $parts = [];
        foreach (explode('/', str_starts_with($target, '/') ? ltrim($target, '/') : $dir.'/'.$target) as $segment) {
            if ($segment === '..') {
                array_pop($parts);
            } elseif ($segment !== '.' && $segment !== '') {
                $parts[] = $segment;
            }
        }

        return implode('/', $parts);
    }

    private function first(DOMXPath $xpath, string $query, ?DOMElement $context = null): ?DOMElement
    {
        $node = $context ? $xpath->query($query, $context)?->item(0) : $xpath->query($query)?->item(0);

        return $node instanceof DOMElement ? $node : null;
    }
}
