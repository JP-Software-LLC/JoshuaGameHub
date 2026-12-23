# Hub icons
`icons.py` holds the drawings (64x64 grid), `build.py` makes the font, the CSS and `docs/icons.md`.

    pip install fonttools brotli picosvg
    python3 tools/icons/build.py            # add a path (sheet.html) to also get a contact sheet

Add new icons at the end of `icons.py` only: the site refers to them by code, and codes are given in order.
