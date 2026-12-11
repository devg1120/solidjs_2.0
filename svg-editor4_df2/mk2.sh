#!/bin/bash
shopt -s globstar nullglob

TARGET_DIR="./src"
OUTPUT_FILE="./source_block.txt"

# 出力ファイルを初期化
: > "$OUTPUT_FILE"

for file in "$TARGET_DIR"/**/*.ts "$TARGET_DIR"/**/*.tsx; do
    [ -f "$file" ] || continue

    # printf でヘッダを出力（echo より環境差がなく安全）
    printf "=== %s ===\n" "$file" >> "$OUTPUT_FILE"
    
    # 直接 cat して追記（変数に入れないのでインデント・改行が維持される）
    cat "$file" >> "$OUTPUT_FILE"
    
    # ファイル末尾に改行がない場合に備えて1行空ける
    printf "\n\n" >> "$OUTPUT_FILE"
done

