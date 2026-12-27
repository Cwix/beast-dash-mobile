package com.margelo.nitro.app.bdviewer

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Matrix
import android.graphics.Outline
import android.graphics.RectF
import android.graphics.drawable.Drawable
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.view.ViewOutlineProvider
import android.view.animation.DecelerateInterpolator
import android.widget.ImageView
import android.widget.OverScroller
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

internal class PictureView(context: Context) : ImageView(context) {
  interface Listener {
    fun onTap()
    fun onDragStart()
    fun onDrag(startX: Float, startY: Float, x: Float, y: Float)
    fun onDragEnd(y: Float, velocity: Float)
  }

  var listener: Listener? = null
  var corner = 0f
    set(value) {
      field = value
      clipToOutline = value > 0
      invalidateOutline()
    }

  private val place = Matrix()
  private val scroller = OverScroller(context)
  private var animator: ValueAnimator? = null
  private var fit = 1f
  private var zoom = 1f
  private var left = 0f
  private var top = 0f
  private var dragging = false
  private var dragX = 0f
  private var dragY = 0f
  private var flung = 0f
  private var severalFingers = false

  private val pictureWidth get() = (drawable?.intrinsicWidth ?: 0) * fit * zoom
  private val pictureHeight get() = (drawable?.intrinsicHeight ?: 0) * fit * zoom
  private val maxZoom: Float
    get() {
      val fill = max(width / (pictureWidth / zoom), height / (pictureHeight / zoom))
      return maxOf(4f, fill * 1.5f, 1 / fit)
    }

  val isZoomed get() = zoom > 1.01f

  private val pinch = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
    override fun onScaleBegin(detector: ScaleGestureDetector): Boolean {
      stop()
      return true
    }

    override fun onScale(detector: ScaleGestureDetector): Boolean {
      zoomTo(zoom * detector.scaleFactor, detector.focusX, detector.focusY)
      return true
    }
  })

  private val gestures = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
    override fun onDown(e: MotionEvent) = true

    override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
      listener?.onTap()
      return true
    }

    override fun onDoubleTap(e: MotionEvent): Boolean {
      if (drawable != null) toggleZoom(e.x, e.y)
      return true
    }

    override fun onScroll(e1: MotionEvent?, e2: MotionEvent, distanceX: Float, distanceY: Float): Boolean {
      if (dragging) return true
      if (isZoomed) {
        val before = left
        left -= distanceX
        top -= distanceY
        apply()
        val stuck = abs(distanceX) > abs(distanceY) && left == before
        if (stuck && !severalFingers) parent.requestDisallowInterceptTouchEvent(false)
      } else if (!severalFingers && e1 != null && abs(distanceY) > abs(distanceX)) {
        dragging = true
        dragX = e2.rawX
        dragY = e2.rawY
        parent.requestDisallowInterceptTouchEvent(true)
        listener?.onDragStart()
      }
      return true
    }

    override fun onFling(e1: MotionEvent?, e2: MotionEvent, velocityX: Float, velocityY: Float): Boolean {
      flung = velocityY
      if (!dragging && isZoomed && !severalFingers) {
        val minX = min(0f, width - pictureWidth).roundToInt()
        val minY = min(0f, height - pictureHeight).roundToInt()
        scroller.fling(left.roundToInt(), top.roundToInt(), velocityX.roundToInt(), velocityY.roundToInt(), minX, 0, minY, 0)
        postInvalidateOnAnimation()
      }
      return true
    }
  })

  init {
    scaleType = ScaleType.MATRIX
    outlineProvider = object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) {
        val shown = shown()
        outline.setRoundRect(shown.left.roundToInt(), shown.top.roundToInt(), shown.right.roundToInt(), shown.bottom.roundToInt(), corner)
      }
    }
  }

  fun shown() = RectF(left, top, left + pictureWidth, top + pictureHeight)

  fun show(picture: Drawable?) {
    val old = drawable
    val same = old != null && picture != null &&
      abs(old.intrinsicWidth.toFloat() / old.intrinsicHeight - picture.intrinsicWidth.toFloat() / picture.intrinsicHeight) < 0.01f
    setImageDrawable(picture)
    if (!same) zoom = 1f
    measureFit()
    apply()
  }

  fun resetZoom() {
    stop()
    zoom = 1f
    apply()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    zoom = 1f
    measureFit()
    apply()
  }

  private fun measureFit() {
    val picture = drawable ?: return
    if (width == 0 || height == 0) return
    fit = min(width.toFloat() / picture.intrinsicWidth, height.toFloat() / picture.intrinsicHeight)
  }

  private fun apply() {
    left = inside(left, pictureWidth, width)
    top = inside(top, pictureHeight, height)
    place.setScale(fit * zoom, fit * zoom)
    place.postTranslate(left, top)
    imageMatrix = place
  }

  private fun inside(at: Float, size: Float, room: Int) =
    if (size <= room) (room - size) / 2 else at.coerceIn(room - size, 0f)

  private fun zoomTo(next: Float, x: Float, y: Float) {
    if (drawable == null) return
    val target = next.coerceIn(1f, maxZoom)
    val change = target / zoom
    left = x - (x - left) * change
    top = y - (y - top) * change
    zoom = target
    apply()
  }

  private fun toggleZoom(x: Float, y: Float) {
    val fill = max(width / pictureWidth, height / pictureHeight) * zoom
    val target = if (isZoomed) 1f else min(maxZoom, if (fill > 1.2f) fill else 2.5f)
    animator = ValueAnimator.ofFloat(zoom, target).apply {
      duration = 260
      interpolator = DecelerateInterpolator(1.6f)
      addUpdateListener { zoomTo(it.animatedValue as Float, x, y) }
      start()
    }
  }

  private fun stop() {
    animator?.cancel()
    scroller.forceFinished(true)
  }

  override fun computeScroll() {
    if (!scroller.computeScrollOffset()) return
    left = scroller.currX.toFloat()
    top = scroller.currY.toFloat()
    apply()
    postInvalidateOnAnimation()
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        stop()
        severalFingers = false
        flung = 0f
        if (isZoomed) parent.requestDisallowInterceptTouchEvent(true)
      }
      MotionEvent.ACTION_POINTER_DOWN -> {
        severalFingers = true
        parent.requestDisallowInterceptTouchEvent(true)
      }
    }
    if (!dragging) pinch.onTouchEvent(event)
    gestures.onTouchEvent(event)
    if (!dragging) return true
    when (event.actionMasked) {
      MotionEvent.ACTION_MOVE -> listener?.onDrag(dragX, dragY, event.rawX - dragX, event.rawY - dragY)
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
        dragging = false
        val moved = event.rawY - dragY
        if (event.actionMasked == MotionEvent.ACTION_UP) listener?.onDragEnd(moved, flung) else listener?.onDragEnd(0f, 0f)
      }
    }
    return true
  }
}
