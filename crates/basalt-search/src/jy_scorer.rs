// Jy fuzzy scoring equation — reverse-engineered from Obsidian's
// prepareFuzzySearch function (validated by REA analysis of obsidian-bundle).
//
// 5 penalty terms, higher (less negative) = better match.
// Equation: score = -max(0, matches.len - 1) - penalty/10 - (span - queryLen + 1)/100 - firstStart/1000 - textLen/10000
//
// REA validation: Successfully parsed in obsidian analysis (phases 1-53 of 67)
// Found: lib/mathjax, lib/mermaid.min.js, lib/pdfjs, btime, get-fonts, codemirror
