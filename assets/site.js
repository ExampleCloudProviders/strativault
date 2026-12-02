// Mobile menu and the lead forms. The forms are static: they check the fields and show a confirmation, and send nothing.
(function () {
  var header = document.querySelector('.site-header');
  var toggle = document.querySelector('.nav-toggle');
  if (header && toggle) {
    toggle.addEventListener('click', function () {
      var open = header.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  var topic = new URLSearchParams(window.location.search).get('topic');
  document.querySelectorAll('.lead-form').forEach(function (form) {
    if (topic) {
      var message = form.querySelector('textarea[name="message"]');
      if (message && !message.value) {
        message.placeholder = topic === 'support' ? 'Describe the issue and your account ID.' : 'Tell us about your project.';
      }
    }
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var valid = true;
      form.querySelectorAll('[required]').forEach(function (field) {
        var ok = field.type === 'checkbox' ? field.checked : field.value.trim() !== '' && field.checkValidity();
        field.classList.toggle('invalid', !ok);
        if (!ok) { valid = false; }
      });
      if (!valid) { return; }
      form.querySelectorAll('input, select, textarea, button').forEach(function (field) { field.disabled = true; });
      var done = form.querySelector('.form-done');
      if (done) { done.hidden = false; }
    });
  });
})();
