#!/bin/bash
shopt -s globstar nullglob

TARGET_DIR="./src"

for file in "$TARGET_DIR"/**/*.ts "$TARGET_DIR"/**/*.tsx; do
    # ディレクトリ名が偶然 .ts で終わるケースを除外
    [ -f "$file" ] || continue

    echo "=== $file ==="
    echo ```
    cat $file
    echo ""
    echo ```
    echo ""
done

