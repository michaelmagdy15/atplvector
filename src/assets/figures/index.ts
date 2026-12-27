/**
 * FAA figure images:
 * - PPL figures bundled from src/assets/figures (Jeppesen PPL Appendix 2).
 * - IR figures served statically from /faa-figures/ir/figure_<N>.jpg.
 * - CPL figures served statically from /faa-figures/cpl/figure_<N>.jpg (official FAA supplement).
 */

const modules = import.meta.glob<{ default: string }>('./*.jpg', { eager: true });

const figureImages: Record<number, string> = {};
for (const [path, mod] of Object.entries(modules)) {
    const match = path.match(/figure_(\d+)\.jpg$/);
    if (match) {
        figureImages[parseInt(match[1], 10)] = mod.default;
    }
}

// Verified figure numbers present on disk in public/faa-figures/ir/figure_<N>.jpg
const IR_VERIFIED_FIGURES = new Set<number>([
    1, 2, 3, 4, 5, 7, 8, 9, 12, 13, 18, 19, 20, 24, 27, 29, 30, 31, 32, 34,
    35, 36, 38, 40, 41, 42, 44, 46, 47, 48, 49, 50, 52, 53, 55, 58, 59, 60, 61, 64,
    65, 66, 67, 69, 71, 72, 73, 74, 76, 77, 78, 80, 81, 82, 85, 86, 87, 88, 89, 90,
    91, 92, 93, 94, 95, 96, 97, 98, 99, 106, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118,
    119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 133, 134, 135, 136, 137, 138, 139,
    140, 141, 142, 144, 145, 146, 147, 148, 149, 150, 151, 155, 156, 157, 158, 159, 160, 161, 162, 163,
    164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183,
    184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202, 203,
    204, 205, 206, 208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220, 221, 222, 223, 224,
    225, 226, 227, 228, 229, 230, 231, 232, 233, 234, 235, 236, 237, 238, 239, 240, 241, 242, 243, 244,
    245, 247, 248, 249, 250, 251, 252, 253, 254, 255, 256, 257, 258, 259, 260, 261, 262, 263, 264, 265,
    266, 267, 268, 269, 270, 271,
]);

// Populated once CPL supplement figures are extracted into public/faa-figures/cpl.
export const CPL_VERIFIED_FIGURES = new Set<number>([1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 14, 15, 17, 31, 32, 34, 35, 38, 51, 52, 53, 54, 56, 57, 60, 61, 64, 66, 67, 68]);

export function getFAAFigureUrl(mode: string | undefined, figureRef: number | undefined): string | undefined {
    if (!figureRef || figureRef <= 0) return undefined;
    if (mode === 'ir') {
        return IR_VERIFIED_FIGURES.has(figureRef)
            ? `/faa-figures/ir/figure_${figureRef}.jpg`
            : undefined;
    }
    if (mode === 'cpl') {
        return CPL_VERIFIED_FIGURES.has(figureRef)
            ? `/faa-figures/cpl/figure_${figureRef}.jpg`
            : undefined;
    }
    return figureImages[figureRef];
}

export function getFAAFigureUrls(mode: string | undefined, figureRef?: number, figureRefs?: number[]): { number: number; url?: string }[] {
    const nums = new Set<number>();
    if (figureRef) nums.add(figureRef);
    (figureRefs || []).forEach(n => { if (n) nums.add(n); });
    return Array.from(nums).map(number => ({ number, url: getFAAFigureUrl(mode, number) }));
}

export default figureImages;
