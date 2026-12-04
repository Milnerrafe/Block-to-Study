// Demo block page script.
//
// The extension provides three globals to this page:
//   window.blockedSite -> hostname that triggered the block (string)
//   window.blockedUrl  -> the full URL that was requested (string)
//   allowThrough()     -> call to dismiss the block page and load the site
//
// This demo waits 5 seconds, then unlocks the button. Clicking it calls
// allowThrough(), which records the pass and loads the original page.
//
// Note: this code runs directly — no DOMContentLoaded wrapper — because the
// extension injects it after every element above the <script> tag already
// exists in the page.

// Show which site was blocked.
var nameEl = document.getElementById('site-name');
if (nameEl && window.blockedSite) {
  nameEl.textContent = window.blockedSite + ' is blocked';
}

var button = document.getElementById('continue');
var countdownEl = document.getElementById('countdown');
var line = document.getElementById('countdown-line');

var secondsLeft = 5;
var timer = setInterval(function () {
  secondsLeft -= 1;
  if (secondsLeft <= 0) {
    clearInterval(timer);
    line.textContent = 'You may continue.';
    button.disabled = false;
    button.focus();
  } else {
    countdownEl.textContent = String(secondsLeft);
  }
}, 1000);

button.addEventListener('click', function () {
  // Hand control back to the extension: the block page is dismissed,
  // the real site loads, and the re-block timeout starts from now.
  allowThrough();
});
