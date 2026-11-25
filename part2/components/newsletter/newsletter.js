/* global showToast */
/* exported handleSignup */
function handleSignup() {
  const email = document.getElementById('emailInput').value;
  if (email && email.includes('@')) {
    showToast('🎉 Welcome to Breezy! Check your inbox (or just inhale).');
    document.getElementById('emailInput').value = '';
  } else {
    showToast('⚠️ Please enter a valid email. We need it for... air reasons.');
  }
}
