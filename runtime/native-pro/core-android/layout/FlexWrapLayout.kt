package org.danphe.nativepro.layout

import android.content.Context
import android.view.ViewGroup
import kotlin.math.max

/**
 * FlexWrapLayout.kt
 * Pure native wrapping flow container for Tailwind `flex-wrap` and inline-flowing blocks.
 * Measures children at natural widths and wraps items cleanly onto new rows without
 * compressing siblings or clipping offscreen edges. Zero JSON, zero regex.
 */
class FlexWrapLayout(context: Context) : ViewGroup(context) {

    var itemGapPx: Int = 0
    var justifyMode: Int = 0

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val wMode = MeasureSpec.getMode(widthMeasureSpec)
        val wSize = MeasureSpec.getSize(widthMeasureSpec)
        val hasMaxW = (wMode != MeasureSpec.UNSPECIFIED && wSize > 0)
        val availW = if (hasMaxW) (wSize - paddingLeft - paddingRight).coerceAtLeast(1) else Int.MAX_VALUE

        var lineW = 0
        var lineH = 0
        var maxLineW = 0
        var totalH = 0
        var itemsOnLine = 0

        for (i in 0 until childCount) {
            val child = getChildAt(i)
            if (child.visibility == GONE) continue

            val lp = (child.layoutParams as? MarginLayoutParams)
                ?: MarginLayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)

            val cwSpec = when {
                lp.width == LayoutParams.MATCH_PARENT && hasMaxW ->
                    MeasureSpec.makeMeasureSpec((availW - lp.leftMargin - lp.rightMargin).coerceAtLeast(0), MeasureSpec.EXACTLY)
                lp.width >= 0 ->
                    MeasureSpec.makeMeasureSpec(lp.width, MeasureSpec.EXACTLY)
                hasMaxW ->
                    MeasureSpec.makeMeasureSpec((availW - lp.leftMargin - lp.rightMargin).coerceAtLeast(0), MeasureSpec.AT_MOST)
                else ->
                    MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED)
            }
            val chSpec = if (lp.height >= 0) {
                MeasureSpec.makeMeasureSpec(lp.height, MeasureSpec.EXACTLY)
            } else {
                MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED)
            }

            child.measure(cwSpec, chSpec)
            val cw = child.measuredWidth + lp.leftMargin + lp.rightMargin
            val ch = child.measuredHeight + lp.topMargin + lp.bottomMargin
            val gapBefore = if (itemsOnLine > 0) itemGapPx else 0

            if (hasMaxW && itemsOnLine > 0 && lineW + gapBefore + cw > availW) {
                maxLineW = max(maxLineW, lineW)
                totalH += lineH + itemGapPx
                lineW = cw
                lineH = ch
                itemsOnLine = 1
            } else {
                lineW += gapBefore + cw
                lineH = max(lineH, ch)
                itemsOnLine++
            }
        }

        if (itemsOnLine > 0) {
            maxLineW = max(maxLineW, lineW)
            totalH += lineH
        }

        val desiredW = maxLineW + paddingLeft + paddingRight
        val desiredH = totalH + paddingTop + paddingBottom
        setMeasuredDimension(
            resolveSize(desiredW, widthMeasureSpec),
            resolveSize(desiredH, heightMeasureSpec)
        )
    }

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
        val availW = (r - l - paddingLeft - paddingRight).coerceAtLeast(1)
        val rows = ArrayList<MutableList<Int>>()
        val rowHeights = ArrayList<Int>()
        var curRow = ArrayList<Int>()
        var lineW = 0
        var lineH = 0

        for (i in 0 until childCount) {
            val child = getChildAt(i)
            if (child.visibility == GONE) continue
            val lp = child.layoutParams as? MarginLayoutParams
            val ml = lp?.leftMargin ?: 0
            val mr = lp?.rightMargin ?: 0
            val mt = lp?.topMargin ?: 0
            val mb = lp?.bottomMargin ?: 0
            val cw = child.measuredWidth + ml + mr
            val ch = child.measuredHeight + mt + mb
            val gapBefore = if (curRow.isNotEmpty()) itemGapPx else 0

            if (curRow.isNotEmpty() && lineW + gapBefore + cw > availW) {
                rows.add(curRow)
                rowHeights.add(lineH)
                curRow = ArrayList()
                lineW = cw
                lineH = ch
            } else {
                lineW += gapBefore + cw
                lineH = max(lineH, ch)
            }
            curRow.add(i)
        }
        if (curRow.isNotEmpty()) {
            rows.add(curRow)
            rowHeights.add(lineH)
        }

        var curY = paddingTop
        for (rIdx in rows.indices) {
            val rowIndices = rows[rIdx]
            val rh = rowHeights[rIdx]
            var rowTotalW = 0
            for (idx in rowIndices) {
                val c = getChildAt(idx)
                val clp = c.layoutParams as? MarginLayoutParams
                rowTotalW += c.measuredWidth + (clp?.leftMargin ?: 0) + (clp?.rightMargin ?: 0)
            }
            if (rowIndices.size > 1) rowTotalW += itemGapPx * (rowIndices.size - 1)
            val freeW = (availW - rowTotalW).coerceAtLeast(0)
            val nItems = rowIndices.size
            val rowGapPx = when {
                justifyMode == 9 && nItems > 1 -> itemGapPx + (freeW / (nItems - 1))
                justifyMode == 10 && nItems > 0 -> itemGapPx + (freeW / nItems)
                justifyMode == 11 && nItems > 0 -> itemGapPx + (freeW / (nItems + 1))
                else -> itemGapPx
            }
            var curX = paddingLeft + when (justifyMode) {
                1, 3, 7, 8 -> freeW / 2
                4 -> freeW
                10 -> if (nItems > 0) freeW / (nItems * 2) else 0
                11 -> if (nItems > 0) freeW / (nItems + 1) else 0
                else -> 0
            }
            for (idx in rowIndices) {
                val child = getChildAt(idx)
                val lp = child.layoutParams as? MarginLayoutParams
                val ml = lp?.leftMargin ?: 0
                val mr = lp?.rightMargin ?: 0
                val mt = lp?.topMargin ?: 0
                val mb = lp?.bottomMargin ?: 0
                val cw = child.measuredWidth
                val ch = child.measuredHeight
                val childTop = curY + mt + ((rh - mt - mb - ch).coerceAtLeast(0)) / 2
                child.layout(curX + ml, childTop, curX + ml + cw, childTop + ch)
                curX += ml + cw + mr + rowGapPx
            }
            curY += rh + itemGapPx
        }
    }

    override fun generateDefaultLayoutParams(): LayoutParams =
        MarginLayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)

    override fun generateLayoutParams(attrs: android.util.AttributeSet?): LayoutParams =
        MarginLayoutParams(context, attrs)

    override fun generateLayoutParams(p: LayoutParams?): LayoutParams =
        if (p is MarginLayoutParams) MarginLayoutParams(p) else MarginLayoutParams(p)

    override fun checkLayoutParams(p: LayoutParams?): Boolean = p is MarginLayoutParams
}
