#!/bin/sh
# Đưa thư mục site/ (bản đã commit) lên nhánh gh-pages.
set -e
cd "$(dirname "$0")/.."
git fetch -q origin gh-pages 2>/dev/null && parent="-p FETCH_HEAD" || parent=
commit=$(git commit-tree "HEAD:site" $parent -m "Đăng bản $(git rev-parse --short HEAD)")
git push origin "$commit:refs/heads/gh-pages"
