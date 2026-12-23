import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { type Editor } from '@tiptap/react';
import katex from 'katex';
import { useEffect, useMemo, useState } from 'react';

export interface EquationTarget {
    latex: string;
    /** Where an equation being changed is; null for a new one. */
    pos: number | null;
    kind: 'inline' | 'block';
}

/** Insert → Equation, or clicking one: LaTeX with a live preview. */
export function EquationDialog({ editor, target, onClose }: { editor: Editor; target: EquationTarget | null; onClose: () => void }) {
    const [latex, setLatex] = useState('');
    const [kind, setKind] = useState<'inline' | 'block'>('inline');
    useEffect(() => {
        if (!target) return;
        setLatex(target.latex);
        setKind(target.kind);
    }, [target]);
    // KaTeX's own output (trust off: no links, no HTML from the input).
    const preview = useMemo(() => {
        try {
            // An empty equation previews as a thin space.
            return katex.renderToString(latex || '\\,', { throwOnError: false, displayMode: kind === 'block' });
        } catch {
            return '';
        }
    }, [latex, kind]);

    const save = () => {
        const chain = editor.chain().focus();
        if (target?.pos != null) {
            if (!latex.trim()) chain.setNodeSelection(target.pos).deleteSelection().run();
            else if (target.kind === 'inline') chain.setNodeSelection(target.pos).updateInlineMath({ latex }).run();
            else chain.setNodeSelection(target.pos).updateBlockMath({ latex }).run();
        } else if (latex.trim()) {
            if (kind === 'inline') chain.insertInlineMath({ latex }).run();
            else chain.insertBlockMath({ latex }).run();
        }
        onClose();
    };

    return (
        <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{target?.pos != null ? 'Edit equation' : 'Insert equation'}</DialogTitle>
                    <DialogDescription>
                        Write it in LaTeX, e.g. \frac{'{a}{b}'}, x^2, \sum_{'{i=1}'}^n, \sqrt{'{x}'}.
                    </DialogDescription>
                </DialogHeader>
                <form
                    className="space-y-3"
                    onSubmit={(event) => {
                        event.preventDefault();
                        save();
                    }}
                >
                    <Input autoFocus value={latex} onChange={(event) => setLatex(event.target.value)} aria-label="LaTeX" className="font-mono" />
                    <div className="bg-muted/50 min-h-16 overflow-x-auto rounded-md p-3 text-center" dangerouslySetInnerHTML={{ __html: preview }} />
                    {target?.pos == null && (
                        <div className="flex gap-4 text-sm">
                            <label className="flex items-center gap-1.5">
                                <input type="radio" checked={kind === 'inline'} onChange={() => setKind('inline')} /> In the line
                            </label>
                            <label className="flex items-center gap-1.5">
                                <input type="radio" checked={kind === 'block'} onChange={() => setKind('block')} /> On its own line
                            </label>
                        </div>
                    )}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button>{target?.pos != null ? 'Save' : 'Insert'}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

const CHARACTERS: Record<string, [string, string][]> = {
    Punctuation: [
        ['–', 'en dash'],
        ['—', 'em dash'],
        ['…', 'ellipsis'],
        ['‘', 'left single quote'],
        ['’', 'right single quote'],
        ['“', 'left double quote'],
        ['”', 'right double quote'],
        ['«', 'left guillemet'],
        ['»', 'right guillemet'],
        ['•', 'bullet'],
        ['·', 'middle dot'],
        ['¶', 'pilcrow'],
        ['§', 'section'],
        ['†', 'dagger'],
        ['‡', 'double dagger'],
        ['¡', 'inverted exclamation'],
        ['¿', 'inverted question'],
        ['©', 'copyright'],
        ['®', 'registered'],
        ['™', 'trademark'],
        ['°', 'degree'],
        ['′', 'prime'],
        ['″', 'double prime'],
        ['№', 'numero'],
    ],
    Currency: [
        ['€', 'euro'],
        ['£', 'pound'],
        ['$', 'dollar'],
        ['¥', 'yen'],
        ['₹', 'rupee'],
        ['₽', 'ruble'],
        ['₩', 'won'],
        ['₺', 'lira'],
        ['₿', 'bitcoin'],
        ['¢', 'cent'],
        ['ƒ', 'florin'],
        ['₴', 'hryvnia'],
        ['₪', 'shekel'],
        ['฿', 'baht'],
    ],
    Math: [
        ['±', 'plus minus'],
        ['×', 'times'],
        ['÷', 'divide'],
        ['≠', 'not equal'],
        ['≈', 'approximately'],
        ['≤', 'less or equal'],
        ['≥', 'greater or equal'],
        ['∞', 'infinity'],
        ['√', 'square root'],
        ['∑', 'sum'],
        ['∏', 'product'],
        ['∫', 'integral'],
        ['∂', 'partial'],
        ['∆', 'delta'],
        ['∇', 'nabla'],
        ['∈', 'element of'],
        ['∉', 'not element of'],
        ['∩', 'intersection'],
        ['∪', 'union'],
        ['⊂', 'subset'],
        ['∀', 'for all'],
        ['∃', 'exists'],
        ['¬', 'not'],
        ['∧', 'and'],
        ['∨', 'or'],
        ['‰', 'per mille'],
        ['½', 'one half'],
        ['¼', 'one quarter'],
        ['¾', 'three quarters'],
        ['²', 'squared'],
        ['³', 'cubed'],
        ['π', 'pi'],
        ['µ', 'micro'],
    ],
    Arrows: [
        ['←', 'left arrow'],
        ['→', 'right arrow'],
        ['↑', 'up arrow'],
        ['↓', 'down arrow'],
        ['↔', 'left right arrow'],
        ['⇐', 'double left arrow'],
        ['⇒', 'double right arrow'],
        ['⇔', 'double left right arrow'],
        ['↵', 'return'],
        ['⟵', 'long left arrow'],
        ['⟶', 'long right arrow'],
        ['↗', 'north east arrow'],
        ['↘', 'south east arrow'],
    ],
    Greek: [
        ['α', 'alpha'],
        ['β', 'beta'],
        ['γ', 'gamma'],
        ['δ', 'delta'],
        ['ε', 'epsilon'],
        ['θ', 'theta'],
        ['λ', 'lambda'],
        ['μ', 'mu'],
        ['σ', 'sigma'],
        ['τ', 'tau'],
        ['φ', 'phi'],
        ['ω', 'omega'],
        ['Γ', 'capital gamma'],
        ['Δ', 'capital delta'],
        ['Θ', 'capital theta'],
        ['Λ', 'capital lambda'],
        ['Σ', 'capital sigma'],
        ['Φ', 'capital phi'],
        ['Ω', 'capital omega'],
    ],
    Shapes: [
        ['✓', 'check'],
        ['✔', 'heavy check'],
        ['✗', 'ballot x'],
        ['★', 'star'],
        ['☆', 'white star'],
        ['♥', 'heart'],
        ['♦', 'diamond'],
        ['♣', 'club'],
        ['♠', 'spade'],
        ['■', 'black square'],
        ['□', 'white square'],
        ['●', 'black circle'],
        ['○', 'white circle'],
        ['▲', 'triangle up'],
        ['▼', 'triangle down'],
        ['◆', 'black diamond'],
        ['☐', 'ballot box'],
        ['☑', 'ballot box checked'],
        ['☎', 'telephone'],
        ['✉', 'envelope'],
        ['✂', 'scissors'],
        ['☀', 'sun'],
        ['☁', 'cloud'],
        ['☂', 'umbrella'],
    ],
    Emoji: [
        ['😀', 'grinning face'],
        ['😄', 'smile'],
        ['😂', 'tears of joy'],
        ['🙂', 'slight smile'],
        ['😉', 'wink'],
        ['😍', 'heart eyes'],
        ['🤔', 'thinking'],
        ['😎', 'sunglasses'],
        ['😢', 'crying'],
        ['😡', 'angry'],
        ['👍', 'thumbs up'],
        ['👎', 'thumbs down'],
        ['👏', 'clapping'],
        ['🙏', 'folded hands'],
        ['💪', 'flexed biceps'],
        ['👀', 'eyes'],
        ['🎉', 'party popper'],
        ['🔥', 'fire'],
        ['✨', 'sparkles'],
        ['💡', 'light bulb'],
        ['📌', 'pushpin'],
        ['📅', 'calendar'],
        ['📈', 'chart up'],
        ['📉', 'chart down'],
        ['✅', 'check mark button'],
        ['❌', 'cross mark'],
        ['⚠️', 'warning'],
        ['❓', 'question'],
        ['❗', 'exclamation'],
        ['🚀', 'rocket'],
        ['⏰', 'alarm clock'],
        ['💬', 'speech balloon'],
        ['📎', 'paperclip'],
        ['🔒', 'lock'],
        ['🌍', 'globe'],
        ['☕', 'coffee'],
    ],
};

/** Insert → Special characters: symbols, currencies, maths, arrows, Greek, shapes and emoji, searchable by name. */
export function SpecialCharactersDialog({ editor, open, onClose }: { editor: Editor; open: boolean; onClose: () => void }) {
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState('Punctuation');
    useEffect(() => setQuery(''), [open]);
    const shown = query.trim()
        ? Object.values(CHARACTERS)
              .flat()
              .filter(([char, name]) => name.includes(query.trim().toLowerCase()) || char === query.trim())
        : CHARACTERS[category];

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>Special characters</DialogTitle>
                </DialogHeader>
                <Input
                    autoFocus
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search (e.g. euro, arrow, check)"
                    aria-label="Search characters"
                />
                {!query.trim() && (
                    <div className="flex flex-wrap gap-1">
                        {Object.keys(CHARACTERS).map((name) => (
                            <button
                                key={name}
                                type="button"
                                onClick={() => setCategory(name)}
                                className={cn(
                                    'rounded-full px-3 py-1 text-sm',
                                    category === name ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
                                )}
                            >
                                {name}
                            </button>
                        ))}
                    </div>
                )}
                <div className="grid max-h-72 grid-cols-8 gap-1 overflow-y-auto sm:grid-cols-10">
                    {shown.map(([char, name]) => (
                        <button
                            key={char + name}
                            type="button"
                            title={name}
                            aria-label={name}
                            onClick={() => editor.chain().focus().insertContent(char).run()}
                            className="hover:bg-muted flex aspect-square items-center justify-center rounded-md border text-xl"
                        >
                            {char}
                        </button>
                    ))}
                    {shown.length === 0 && <p className="text-muted-foreground col-span-full py-6 text-center text-sm">Nothing matches.</p>}
                </div>
            </DialogContent>
        </Dialog>
    );
}

/** Format → Line & paragraph spacing → Custom spacing: line spacing, and points before and after the paragraph. */
export function CustomSpacingDialog({ editor, open, onClose }: { editor: Editor; open: boolean; onClose: () => void }) {
    const [line, setLine] = useState('1.15');
    const [before, setBefore] = useState('0');
    const [after, setAfter] = useState('0');
    useEffect(() => {
        if (!open) return;
        const attributes = editor.getAttributes(editor.isActive('heading') ? 'heading' : 'paragraph');
        setLine(String(attributes.lineSpacing ?? '1.15'));
        setBefore(String(attributes.spaceBefore ?? 0));
        setAfter(String(attributes.spaceAfter ?? 0));
    }, [open, editor]);
    const clamp = (value: string, max: number) => Math.min(max, Math.max(0, Number(value) || 0));

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-sm">
                <DialogHeader>
                    <DialogTitle>Custom spacing</DialogTitle>
                </DialogHeader>
                <form
                    className="space-y-4"
                    onSubmit={(event) => {
                        event.preventDefault();
                        editor
                            .chain()
                            .focus()
                            .setLineSpacing(String(Math.max(0.5, clamp(line, 5)) || 1.15))
                            .setParagraphSpacing({ before: clamp(before, 200), after: clamp(after, 200) })
                            .run();
                        onClose();
                    }}
                >
                    <label className="flex items-center justify-between gap-3 text-sm">
                        Line spacing
                        <Input
                            type="number"
                            min={0.5}
                            max={5}
                            step={0.05}
                            className="w-24"
                            value={line}
                            onChange={(event) => setLine(event.target.value)}
                        />
                    </label>
                    <label className="flex items-center justify-between gap-3 text-sm">
                        Before paragraph (pt)
                        <Input
                            type="number"
                            min={0}
                            max={200}
                            step={1}
                            className="w-24"
                            value={before}
                            onChange={(event) => setBefore(event.target.value)}
                        />
                    </label>
                    <label className="flex items-center justify-between gap-3 text-sm">
                        After paragraph (pt)
                        <Input
                            type="number"
                            min={0}
                            max={200}
                            step={1}
                            className="w-24"
                            value={after}
                            onChange={(event) => setAfter(event.target.value)}
                        />
                    </label>
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button>Apply</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

/** Format → Image options: alt text for screen readers and a border. */
export function ImageOptionsDialog({ editor, open, onClose }: { editor: Editor; open: boolean; onClose: () => void }) {
    const [alt, setAlt] = useState('');
    const [width, setWidth] = useState(0);
    const [color, setColor] = useState('#000000');
    useEffect(() => {
        if (!open) return;
        const attributes = editor.getAttributes('image');
        setAlt(attributes.alt ?? '');
        setWidth(Number(attributes.borderWidth) || 0);
        setColor(attributes.borderColor ?? '#000000');
    }, [open, editor]);

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Image options</DialogTitle>
                </DialogHeader>
                <form
                    className="space-y-4"
                    onSubmit={(event) => {
                        event.preventDefault();
                        editor
                            .chain()
                            .focus()
                            .updateAttributes('image', { alt: alt.trim() || null, borderWidth: width || null, borderColor: width ? color : null })
                            .run();
                        onClose();
                    }}
                >
                    <label className="block text-sm">
                        <span className="mb-1 block font-medium">Alt text</span>
                        <textarea
                            className="border-input w-full rounded-md border bg-transparent px-3 py-2 text-sm"
                            rows={3}
                            maxLength={1000}
                            placeholder="Describe the picture for people who can't see it"
                            value={alt}
                            onChange={(event) => setAlt(event.target.value)}
                        />
                    </label>
                    <div className="flex items-end gap-3 text-sm">
                        <label className="flex-1">
                            <span className="mb-1 block font-medium">Border</span>
                            <select
                                className="border-input h-9 w-full rounded-md border bg-transparent px-2"
                                value={width}
                                onChange={(event) => setWidth(Number(event.target.value))}
                            >
                                <option value={0}>None</option>
                                {[1, 2, 3, 4, 6, 8].map((size) => (
                                    <option key={size} value={size}>
                                        {size} px
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            <span className="mb-1 block font-medium">Colour</span>
                            <input
                                type="color"
                                aria-label="Border colour"
                                disabled={!width}
                                value={color}
                                onChange={(event) => setColor(event.target.value)}
                                className="h-9 w-16 cursor-pointer rounded-md border p-1 disabled:opacity-40"
                            />
                        </label>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button>Apply</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
