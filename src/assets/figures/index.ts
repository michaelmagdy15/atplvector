/**
 * FAA figure images extracted from Jeppesen Private Pilot Test Guide (Appendix 2)
 * and FAA-CT-8080-3F Instrument Rating Testing Supplement (served statically from
 * `/faa-figures/ir/figure_<N>.jpg` so IR numbering never collides with PPL/CPL).
 */

const modules = import.meta.glob<{ default: string }>('./*.jpg', { eager: true });

const figureImages: Record<number, string> = {};
for (const [path, mod] of Object.entries(modules)) {
    const match = path.match(/figure_(\d+)\.jpg$/);
    if (match) {
        figureImages[parseInt(match[1], 10)] = mod.default;
    }
}

export function getFAAFigureUrl(mode: string | undefined, figureRef: number | undefined): string | undefined {
    if (!figureRef || figureRef <= 0) return undefined;
    // Temporarily hide CPL & IR figures until verified dedicated supplements are provided
    if (mode === 'cpl' || mode === 'ir') {
        return undefined;
    }
    return figureImages[figureRef];
}

export default figureImages;
