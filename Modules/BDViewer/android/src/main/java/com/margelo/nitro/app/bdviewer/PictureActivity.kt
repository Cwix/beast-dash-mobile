package com.margelo.nitro.app.bdviewer

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Color
import android.graphics.RectF
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.ViewTreeObserver
import android.view.animation.PathInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.Toast
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.recyclerview.widget.RecyclerView
import androidx.viewpager2.widget.MarginPageTransformer
import androidx.viewpager2.widget.ViewPager2
import com.margelo.nitroui.runtime.R
import java.lang.ref.WeakReference
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.min

internal class PictureSession(
  val names: List<String>,
  val urls: List<String>,
  val links: List<String?>,
  val captions: List<String?>,
  val headers: Map<String, String>,
  val sources: List<WeakReference<View>>,
  var index: Int,
)

class PictureActivity : Activity() {
  private lateinit var shown: PictureSession
  private lateinit var root: FrameLayout
  private lateinit var backdrop: View
  private lateinit var pager: ViewPager2
  private lateinit var top: ViewerBar
  private lateinit var foot: ViewerFoot
  private lateinit var saveButton: ViewerButton
  private lateinit var copyButton: ViewerButton
  private lateinit var linkButton: ViewerButton
  private lateinit var shareButton: ViewerButton

  private val work = Executors.newFixedThreadPool(2)
  private val pages = mutableMapOf<Int, PicturePage>()
  private val placeholders = mutableMapOf<Int, Drawable>()
  private val pictures = mutableMapOf<Int, Drawable>()
  private val originals = mutableMapOf<Int, ByteArray>()
  private val states = mutableMapOf<Int, PageState>()
  private var moving = true
  private var ended = false
  private var barsShown = true
  private var barsBeforeDrag = true

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val asked = session
    if (asked == null) {
      ended = true
      finish()
      return
    }
    shown = asked
    current = this
    coverCutout()
    WindowCompat.setDecorFitsSystemWindows(window, false)
    WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = false
    shown.sources.forEachIndexed { at, source -> source.get()?.let(::pictureIn)?.let { placeholders[at] = it } }
    build()
    setContentView(root)
    root.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
      override fun onPreDraw(): Boolean {
        root.viewTreeObserver.removeOnPreDrawListener(this)
        open()
        return true
      }
    })
  }

  private fun build() {
    backdrop = View(this).apply {
      setBackgroundColor(Color.BLACK)
      alpha = 0f
    }
    pager = ViewPager2(this).apply {
      adapter = Pages()
      offscreenPageLimit = 1
      setPageTransformer(MarginPageTransformer(dp(20)))
      setCurrentItem(shown.index, false)
      registerOnPageChangeCallback(object : ViewPager2.OnPageChangeCallback() {
        override fun onPageSelected(position: Int) = select(position)
      })
    }
    top = ViewerBar(this, shown.names[shown.index]) { close() }
    root = FrameLayout(this)
    saveButton = ViewerButton(this, R.drawable.bd_viewer_save, "Save to photos", false, ::save)
    copyButton = ViewerButton(this, R.drawable.bd_viewer_copy, "Copy picture", false, ::copyPicture)
    linkButton = ViewerButton(this, R.drawable.bd_viewer_link, "Copy link", false, ::copyLink)
    shareButton = ViewerButton(this, R.drawable.bd_viewer_share, "Share", false, ::share)
    val tools = LinearLayout(this).apply {
      background = glass()
      setPadding(dp(6), dp(2), dp(6), dp(2))
      addView(copyButton)
      addView(linkButton)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) addView(saveButton)
      addView(shareButton)
    }
    foot = ViewerFoot(this, tools)
    root.addView(backdrop, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    root.addView(pager, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    root.addView(top, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
    root.addView(foot, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM))
    top.alpha = 0f
    foot.alpha = 0f
    select(shown.index)
  }

  private fun select(position: Int) {
    if (position != shown.index) pages[shown.index]?.picture?.resetZoom()
    shown.index = position
    top.show(shown.names[position], if (shown.names.size > 1) "${position + 1} of ${shown.names.size}" else null)
    foot.show(shown.captions[position])
    linkButton.visibility = if (shown.links[position].isNullOrEmpty()) View.GONE else View.VISIBLE
    refreshTools()
    ask(position)
    for (near in shown.names.indices) {
      if (isNear(near)) {
        ask(near)
      } else if (pictures.remove(near) != null) {
        originals.remove(near)
        states.remove(near)
        refresh(near)
      }
    }
  }

  private fun isNear(index: Int) = abs(index - shown.index) <= 1

  private fun ask(index: Int) {
    if (states[index] != null) return
    states[index] = PageState.LOADING
    refresh(index)
    work.execute {
      val bytes = PictureFiles.load(shown.urls[index], shown.headers)
      val picture = bytes?.let { PictureFiles.decode(this, it) }
      runOnUiThread {
        if (ended) return@runOnUiThread
        if (!isNear(index)) {
          states.remove(index)
          return@runOnUiThread
        }
        if (picture == null || bytes == null) {
          states[index] = PageState.FAILED
        } else {
          states[index] = PageState.LOADED
          pictures[index] = picture
          originals[index] = bytes
        }
        refresh(index)
        refreshTools()
      }
    }
  }

  private fun refresh(index: Int) {
    pages[index]?.show(pictures[index] ?: placeholders[index], states[index] ?: PageState.LOADING)
  }

  private fun refreshTools() {
    val ready = originals[shown.index] != null
    for (button in listOf(saveButton, copyButton, shareButton)) button.isEnabled = ready
  }

  private inner class Pages : RecyclerView.Adapter<Pages.Holder>() {
    inner class Holder(val page: PicturePage) : RecyclerView.ViewHolder(page)

    override fun getItemCount() = shown.names.size

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) = Holder(PicturePage(this@PictureActivity))

    override fun onBindViewHolder(holder: Holder, position: Int) {
      val page = holder.page
      pages[position] = page
      page.picture.contentDescription = shown.names[position]
      page.picture.listener = Hand(page.picture)
      page.onRetry = {
        states.remove(position)
        ask(position)
      }
      refresh(position)
    }

    override fun onViewRecycled(holder: Holder) {
      pages.entries.removeAll { it.value === holder.page }
      holder.page.show(null, PageState.LOADED)
    }
  }

  private inner class Hand(private val picture: PictureView) : PictureView.Listener {
    override fun onTap() {
      if (!moving) showBars(!barsShown)
    }

    override fun onDragStart() {
      if (moving) return
      barsBeforeDrag = barsShown
      showBars(false)
      picture.pivotX = 0f
      picture.pivotY = 0f
    }

    override fun onDrag(startX: Float, startY: Float, x: Float, y: Float) {
      if (moving) return
      val progress = min(1f, abs(y) / (root.height / 2f))
      val scale = 1 - 0.3f * progress
      picture.scaleX = scale
      picture.scaleY = scale
      picture.translationX = x + (1 - scale) * startX
      picture.translationY = y + (1 - scale) * startY
      backdrop.alpha = 1 - progress
    }

    override fun onDragEnd(y: Float, velocity: Float) {
      if (moving) return
      val fast = abs(velocity) > dp(800) && velocity * y > 0
      if (fast || abs(y) > dp(120)) {
        close(if (y < 0) -1 else 1)
        return
      }
      picture.animate().scaleX(1f).scaleY(1f).translationX(0f).translationY(0f).setDuration(220).start()
      backdrop.animate().alpha(1f).setDuration(220).start()
      showBars(barsBeforeDrag)
    }
  }

  private fun dp(value: Int) = root.dp(value)

  private fun showBars(visible: Boolean) {
    barsShown = visible
    for (bar in listOf(top, foot)) {
      if (visible) bar.visibility = View.VISIBLE
      bar.animate().alpha(if (visible) 1f else 0f).setDuration(180).withEndAction { if (!visible) bar.visibility = View.INVISIBLE }.start()
    }
    val system = WindowCompat.getInsetsController(window, window.decorView)
    system.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    if (visible) system.show(WindowInsetsCompat.Type.systemBars()) else system.hide(WindowInsetsCompat.Type.systemBars())
  }

  private fun open() {
    val picture = pages[shown.index]?.picture
    val source = visibleSource()
    val from = if (picture?.drawable != null && source != null) frameOf(source, picture.drawable) else null
    top.animate().alpha(1f).setDuration(240).start()
    foot.animate().alpha(1f).setDuration(240).start()
    if (picture == null || source == null || from == null) {
      pager.alpha = 0f
      pager.animate().alpha(1f).setDuration(220).start()
      backdrop.animate().alpha(1f).setDuration(220).withEndAction { moving = false }.start()
      return
    }
    val to = picture.shown()
    source.alpha = 0f
    travel(picture, from.width() / to.width(), from.left, from.top, 1f, to.left, to.top, 0f to 1f) {
      source.alpha = 1f
      moving = false
    }
  }

  private fun close(direction: Int = 1) {
    if (moving || ended) return
    moving = true
    showBars(false)
    val picture = pages[shown.index]?.picture
    if (picture?.drawable == null) {
      root.animate().alpha(0f).setDuration(180).withEndAction { end() }.start()
      return
    }
    picture.resetZoom()
    val source = visibleSource()
    val shownNow = picture.shown()
    val startLeft = picture.translationX + shownNow.left * picture.scaleX
    val startTop = picture.translationY + shownNow.top * picture.scaleY
    if (source == null) {
      picture.animate().translationYBy(direction * root.height.toFloat()).alpha(0f).setDuration(260).withEndAction { end() }.start()
      backdrop.animate().alpha(0f).setDuration(240).start()
      return
    }
    val to = frameOf(source, picture.drawable)
    source.alpha = 0f
    travel(picture, picture.scaleX, startLeft, startTop, to.width() / shownNow.width(), to.left, to.top, backdrop.alpha to 0f) {
      source.alpha = 1f
      end()
    }
  }

  private fun travel(
    picture: PictureView, fromScale: Float, fromLeft: Float, fromTop: Float, toScale: Float, toLeft: Float, toTop: Float,
    dark: Pair<Float, Float>, onEnd: () -> Unit,
  ) {
    val at = picture.shown()
    val small = min(fromScale, toScale)
    val rounded = dp(12).toFloat()
    picture.pivotX = 0f
    picture.pivotY = 0f
    ValueAnimator.ofFloat(0f, 1f).apply {
      duration = 320
      interpolator = PathInterpolator(0.2f, 0f, 0f, 1f)
      addUpdateListener {
        val step = it.animatedValue as Float
        val scale = fromScale + (toScale - fromScale) * step
        picture.scaleX = scale
        picture.scaleY = scale
        picture.translationX = fromLeft + (toLeft - fromLeft) * step - at.left * scale
        picture.translationY = fromTop + (toTop - fromTop) * step - at.top * scale
        picture.corner = rounded * (if (toScale == small) step else 1 - step) / scale
        backdrop.alpha = dark.first + (dark.second - dark.first) * step
      }
      addListener(object : AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: Animator) = onEnd()
      })
      start()
    }
  }

  private fun visibleSource(): View? {
    val source = shown.sources[shown.index].get() ?: return null
    if (!source.isAttachedToWindow || !source.isShown || source.width == 0) return null
    val place = IntArray(2)
    source.getLocationOnScreen(place)
    val seen = place[1] < root.height && place[1] + source.height > 0 && place[0] < root.width && place[0] + source.width > 0
    return if (seen) source else null
  }

  private fun frameOf(source: View, picture: Drawable): RectF {
    val place = IntArray(2)
    val own = IntArray(2)
    source.getLocationOnScreen(place)
    root.getLocationOnScreen(own)
    val fit = min(source.width.toFloat() / picture.intrinsicWidth, source.height.toFloat() / picture.intrinsicHeight)
    val width = picture.intrinsicWidth * fit
    val height = picture.intrinsicHeight * fit
    val left = place[0] - own[0] + (source.width - width) / 2
    val top = place[1] - own[1] + (source.height - height) / 2
    return RectF(left, top, left + width, top + height)
  }

  private fun pictureIn(view: View): Drawable? {
    val image = (view as? ImageView)?.drawable
    if (image is BitmapDrawable) return BitmapDrawable(resources, image.bitmap)
    if (view !is ViewGroup) return null
    for (at in 0 until view.childCount) pictureIn(view.getChildAt(at))?.let { return it }
    return null
  }

  private fun save() {
    val bytes = originals[shown.index] ?: return
    val name = shown.names[shown.index]
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    work.execute {
      val saved = PictureFiles.save(this, name, bytes)
      runOnUiThread {
        if (saved) confirm(saveButton, R.drawable.bd_viewer_save) else say("Couldn't save the image")
      }
    }
  }

  private fun copyPicture() {
    val bytes = originals[shown.index] ?: return
    val name = shown.names[shown.index]
    work.execute {
      val link = runCatching { PictureFiles.shared(this, name, bytes) }.getOrNull()
      runOnUiThread {
        if (ended) return@runOnUiThread
        if (link == null) {
          say("Couldn't copy the picture")
        } else {
          getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newUri(contentResolver, name, link))
          confirm(copyButton, R.drawable.bd_viewer_copy)
        }
      }
    }
  }

  private fun copyLink() {
    val link = shown.links[shown.index] ?: return
    getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Link", link))
    confirm(linkButton, R.drawable.bd_viewer_link)
  }

  private fun share() {
    val bytes = originals[shown.index] ?: return
    val name = shown.names[shown.index]
    work.execute {
      val link = runCatching { PictureFiles.shared(this, name, bytes) }.getOrNull()
      runOnUiThread {
        if (ended) return@runOnUiThread
        if (link == null) {
          say("Couldn't share the picture")
        } else {
          val send = Intent(Intent.ACTION_SEND)
            .setType(PictureFiles.mimeOf(name))
            .putExtra(Intent.EXTRA_STREAM, link)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          send.clipData = ClipData.newUri(contentResolver, name, link)
          startActivity(Intent.createChooser(send, null))
        }
      }
    }
  }

  private fun confirm(button: ViewerButton, icon: Int) {
    button.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK)
    button.setImageResource(R.drawable.bd_viewer_done)
    button.postDelayed({ button.setImageResource(icon) }, 1500)
  }

  private fun say(words: String) = Toast.makeText(this, words, Toast.LENGTH_SHORT).show()

  internal fun end() {
    if (ended) return
    ended = true
    shown.sources[shown.index].get()?.alpha = 1f
    session = null
    current = null
    finish()
    overridePendingTransition(0, 0)
  }

  @Deprecated("Deprecated in Java")
  override fun onBackPressed() = close()

  override fun onDestroy() {
    super.onDestroy()
    work.shutdown()
    if (isFinishing && !ended) {
      ended = true
      session = null
    }
    if (current === this) current = null
  }

  internal companion object {
    var session: PictureSession? = null
    var current: PictureActivity? = null
  }
}
