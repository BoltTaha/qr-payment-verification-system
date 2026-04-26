(function () {
  const API_BASE =
    window.location.hostname === 'localhost'
      ? 'http://localhost:5000'
      : `http://${window.location.hostname}:5000`;

  const params = new URLSearchParams(window.location.search);
  const ref = params.get('ref');
  const amount = params.get('amount');

  if (amount) {
    document.getElementById('amount-display').style.display = 'block';
    document.getElementById('amount-value').textContent = `PKR ${parseFloat(amount).toLocaleString()}`;
  }

  const uploadArea = document.getElementById('upload-area');
  const input = document.getElementById('screenshot');
  const previewContainer = document.getElementById('preview-container');
  const previewImg = document.getElementById('preview-img');
  const placeholder = document.getElementById('placeholder');
  const submitBtn = document.getElementById('submit-btn');
  const form = document.getElementById('upload-form');
  const successMsg = document.getElementById('success-msg');
  const errorMsg = document.getElementById('error-msg');
  const removeBtn = document.getElementById('remove-btn');
  const uploadStatus = document.getElementById('upload-status');

  uploadArea.addEventListener('click', () => input.click());

  input.addEventListener('change', () => {
    const file = input.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showError('File is too large. Maximum size is 10MB.');
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      previewImg.src = e.target.result;
      previewContainer.style.display = 'block';
      placeholder.style.display = 'none';
      submitBtn.disabled = false;
    };
    reader.readAsDataURL(file);
  });

  removeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    input.value = '';
    previewContainer.style.display = 'none';
    placeholder.style.display = 'block';
    submitBtn.disabled = true;
  });

  async function pollUntilDone(submissionId) {
    const maxAttempts = 150;
    for (let i = 0; i < maxAttempts; i++) {
      const r = await fetch(`${API_BASE}/api/upload/status/${submissionId}`);
      const s = await r.json();
      if (!r.ok) throw new Error(s.error || 'Could not check status');
      uploadStatus.textContent =
        s.message + ' This step usually takes 20–60 seconds. You can leave this tab open.';
      if (s.done) return s;
      await new Promise((res) => setTimeout(res, 2000));
    }
    throw new Error(
      'Verification is taking longer than expected. Please try again later or contact support with reference: ' +
        submissionId
    );
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = input.files[0];
    if (!file) return;

    submitBtn.disabled = true;
    submitBtn.classList.add('loading');
    submitBtn.textContent = 'Sending…';
    errorMsg.style.display = 'none';
    form.classList.add('form-busy');
    uploadStatus.style.display = 'block';
    uploadStatus.textContent =
      'Uploading your file. You will get a quick confirmation, then we verify the receipt on the server (AI + security checks).';

    const formData = new FormData();
    formData.append('screenshot', file);
    if (ref) formData.append('ref', ref);
    if (amount) formData.append('expected_amount', amount);

    try {
      const url = `${API_BASE}/api/upload${ref ? '?ref=' + encodeURIComponent(ref) : ''}${
        amount ? (ref ? '&' : '?') + 'amount=' + encodeURIComponent(amount) : ''
      }`;
      const res = await fetch(url, { method: 'POST', body: formData });
      const data = await res.json();

      if (!res.ok) throw new Error(data.error || 'Upload failed');

      if (data.async && res.status === 202) {
        submitBtn.textContent = 'Saved — verifying…';
        uploadStatus.textContent =
          'Your screenshot is saved. Verification runs in the background; this page will update when it finishes.';
        const final = await pollUntilDone(data.submission_id);
        if (final.status === 'error') {
          throw new Error(final.message || 'Verification failed. Please try again.');
        }
        showSuccess(data.submission_id, final);
      } else {
        showSuccess(data.submission_id, data);
      }

      uploadStatus.style.display = 'none';
      form.classList.remove('form-busy');
    } catch (err) {
      showError(err.message || 'Something went wrong. Please try again.');
      submitBtn.disabled = false;
      submitBtn.classList.remove('loading');
      submitBtn.textContent = 'Upload Screenshot';
      uploadStatus.style.display = 'none';
      form.classList.remove('form-busy');
    }
  });

  function showSuccess(submissionId, summary) {
    form.style.display = 'none';
    document.getElementById('amount-display').style.display = 'none';
    successMsg.style.display = 'block';
    document.getElementById('ref-id').textContent = submissionId;
    const sub = document.getElementById('success-sub');
    if (sub) {
      if (summary.status === 'fraud' || summary.is_suspicious) {
        sub.textContent =
          summary.message ||
          'Your file was received. The result was flagged for review (duplicate or risk rules).';
      } else {
        sub.textContent = 'Your payment screenshot has been received and verified.';
      }
    }
    submitBtn.classList.remove('loading');
    submitBtn.textContent = 'Upload Screenshot';
  }

  function showError(msg) {
    errorMsg.textContent = msg;
    errorMsg.style.display = 'block';
  }
})();
