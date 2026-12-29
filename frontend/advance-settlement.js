(function () {
  const DOC_DIGITS = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];

  function readThreeDigits(num, showZeroHundred) {
    const hundred = Math.floor(num / 100);
    const ten = Math.floor((num % 100) / 10);
    const unit = num % 10;
    let out = "";

    if (hundred > 0 || showZeroHundred) {
      out += `${DOC_DIGITS[hundred]} trăm`;
    }

    if (ten > 1) {
      out += `${out ? " " : ""}${DOC_DIGITS[ten]} mươi`;
      if (unit === 1) out += " mốt";
      else if (unit === 4) out += " tư";
      else if (unit === 5) out += " lăm";
      else if (unit > 0) out += ` ${DOC_DIGITS[unit]}`;
    } else if (ten === 1) {
      out += `${out ? " " : ""}mười`;
      if (unit === 5) out += " lăm";
      else if (unit > 0) out += ` ${DOC_DIGITS[unit]}`;
    } else if (unit > 0) {
      if (hundred > 0 || showZeroHundred) out += " lẻ";
      out += `${out ? " " : ""}${DOC_DIGITS[unit]}`;
    }

    return out.trim();
  }

  function amountToVietnameseWords(rawAmount) {
    const rounded = Math.round(Number(rawAmount) || 0);
    if (rounded === 0) return "Không đồng";

    const isNegative = rounded < 0;
    let remaining = Math.abs(rounded);

    const billion = Math.floor(remaining / 1_000_000_000);
    remaining %= 1_000_000_000;
    const million = Math.floor(remaining / 1_000_000);
    remaining %= 1_000_000;
    const thousand = Math.floor(remaining / 1_000);
    const dong = remaining % 1_000;

    const chunks = [];
    if (billion > 0) chunks.push(`${readThreeDigits(billion, false)} tỷ`);
    if (million > 0) chunks.push(`${readThreeDigits(million, billion > 0)} triệu`);
    if (thousand > 0) chunks.push(`${readThreeDigits(thousand, billion > 0 || million > 0)} nghìn`);
    if (dong > 0) chunks.push(readThreeDigits(dong, billion > 0 || million > 0 || thousand > 0));

    const joined = chunks.join(", ").replace(/,\s*$/, "");
    const capitalized = `${joined.charAt(0).toUpperCase()}${joined.slice(1)} đồng`;
    return isNegative ? `Âm ${capitalized.toLowerCase()}` : capitalized;
  }

  function formatMoneyInput(val) {
    const num = Number(val) || 0;
    return num === 0 ? "0" : num.toLocaleString("vi-VN");
  }

  function parseMoneyInput(str) {
    const digitsOnly = String(str || "").replace(/[^\d-]/g, "");
    if (!digitsOnly || digitsOnly === "-") return 0;
    const parsed = Number(digitsOnly);
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  function getTodayDateStr() {
    return new Date().toISOString().split("T")[0];
  }

  function getDefaultLocationDateText() {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, "0");
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const yyyy = now.getFullYear();
    return `Quảng Trị, ngày ${dd} tháng ${mm} năm ${yyyy}`;
  }

  function isTechDepartment(deptName) {
    const d = String(deptName || "").toLowerCase();
    return d.includes("kỹ thuật") || d.includes("ky thuat");
  }

  function buildFormHtml() {
    return `
      <form id="advanceSettlementForm" style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 18px; background: #ffffff;">
        <div id="advEditReasonBox" style="display: none; margin-bottom: 14px; padding: 12px; background: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #f59e0b; border-radius: 4px;">
          <label for="advEditReasonInput" style="font-weight: bold; display: block; margin-bottom: 6px; color: #78350f;">✏️ Lý do sửa phiếu (bắt buộc):</label>
          <textarea id="advEditReasonInput" rows="2" placeholder="Nhập lý do sửa phiếu... (Chỉ reset duyệt lại từ đầu nếu thay đổi số tiền; sửa nội dung, diễn giải hoặc file đính kèm sẽ giữ nguyên tiến trình duyệt hiện tại)" style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box;"></textarea>
          <div style="margin-top: 5px; font-size: 11.5px; color: #92400e;">ℹ️ Lưu ý: Chỉ reset duyệt lại từ đầu nếu <b>thay đổi số tiền</b>; sửa tiêu đề, nội dung, diễn giải hoặc file đính kèm sẽ <b>giữ nguyên tiến trình duyệt hiện tại</b>.</div>
        </div>

  <div style="border-bottom: 1px solid #e2e8f0; padding-bottom: 12px; margin-bottom: 14px;">
    <div style="font-size: 12px; font-weight: bold; color: #475569; text-transform: uppercase;">
      Công ty CP đầu tư BVN Quảng Bình
    </div>
    <h3 style="margin: 6px 0 8px 0; font-size: 18px; color: #0f172a; text-align: center;">
      GIẤY ĐỀ NGHỊ THANH TOÁN TẠM ỨNG
    </h3>
    <div style="display: flex; justify-content: center; align-items: center; gap: 8px;">
      <label for="advRequestCode" style="margin: 0; font-size: 13px; font-weight: bold; color: #334155;">Số phiếu:</label>
      <input type="text" id="advRequestCode" readonly placeholder="Tự động theo hệ thống"
        style="max-width: 220px; text-align: center; background-color: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 4px; padding: 4px 8px; font-weight: bold; color: #0d6efd;">
    </div>
  </div>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 14px;">
          <div class="form-group" style="grid-column: 1 / -1; margin-bottom: 4px;">
            <label for="advGeneralTitle">Tiêu đề nội dung chung:</label>
            <input type="text" id="advGeneralTitle" placeholder="VD: Thanh toán tạm ứng chi phí công tác tháng 12..." required>
          </div>
          <div class="form-group" style="grid-column: 1 / -1; margin-bottom: 4px;">
            <label for="advRecipientTitle">Kính gửi:</label>
            <input type="text" id="advRecipientTitle" value="Giám đốc Công ty CP đầu tư BVN Quảng Bình" required>
          </div>
          <div class="form-group" style="margin-bottom: 4px;">
            <label for="advRequesterName">Họ và tên:</label>
            <input type="text" id="advRequesterName" placeholder="Ví dụ: Lê Chiến Sắc" required>
          </div>
          <div class="form-group" style="margin-bottom: 4px;">
            <label for="advDepartment">Công tác tại bộ phận:</label>
            <select id="advDepartment" class="department-select" required>
              <option value="">-- Chọn phòng ban --</option>
              <option value="Phòng Kỹ Thuật">Phòng Kỹ Thuật</option>
              <option value="Phòng Kế Toán">Phòng Kế Toán</option>
              <option value="Phòng Hành Chính - Nhân Sự">Phòng Hành Chính - Nhân Sự</option>
              <option value="Phòng Kinh Doanh">Phòng Kinh Doanh</option>
              <option value="Ban Giám Đốc">Ban Giám Đốc</option>
            </select>
          </div>
        </div>

        <div style="margin: 6px 0 8px 0; font-size: 13.5px; font-weight: 600; color: #0f172a;">
          Đề nghị thanh toán tạm ứng các khoản sau:
        </div>

        <div style="overflow-x: auto;">
          <table class="detail-table" style="margin-top: 8px;">
            <thead>
              <tr>
                <th style="width: 7%; text-align: center;">STT</th>
                <th style="width: 36%;">Diễn giải</th>
                <th style="width: 17%; text-align: right;">Số tiền đề nghị</th>
                <th style="width: 14%; text-align: right;">Số tiền duyệt</th>
                <th style="width: 21%; text-align: center;">File đính kèm / Ghi chú</th>
                <th style="width: 5%; text-align: center;">Xóa</th>
              </tr>
            </thead>
            <tbody id="advTableBody">
              <tr style="background: #f8fafc; font-weight: bold;">
                <td style="text-align: center;">I</td>
                <td>Số tiền đã tạm ứng</td>
                <td id="advTotalAdvanceDisplay" style="text-align: right;">0</td>
                <td></td>
                <td rowspan="3">
                  <input type="text" id="advAdvanceNote" placeholder="Ghi chú tạm ứng...">
                </td>
                <td></td>
              </tr>
              <tr>
                <td style="text-align: center;">1</td>
                <td>Số tiền đã tạm ứng các kỳ trước chi chưa hết</td>
                <td>
                  <input type="text" id="advPrevUnspent" value="0" style="text-align: right;">
                </td>
                <td></td>
                <td></td>
              </tr>
              <tr>
                <td style="text-align: center;">2</td>
                <td>Số tiền tạm ứng kỳ này</td>
                <td>
                  <input type="text" id="advCurrentAdvance" value="0" style="text-align: right;">
                </td>
                <td></td>
                <td></td>
              </tr>

              <tr style="background: #f8fafc; font-weight: bold;">
                <td style="text-align: center;">II</td>
                <td>
                  Số tiền đã chi
                  <button type="button" id="advAddExpenseBtn" style="margin-left: 8px; padding: 2px 8px; font-size: 12px; background: #17a2b8;">+ Thêm khoản chi</button>
                </td>
                <td id="advTotalSpentDisplay" style="text-align: right;">0</td>
                <td></td>
                <td></td>
                <td></td>
              </tr>
            </tbody>
            <tbody id="advExpenseRowsBody"></tbody>
            <tbody>
              <tr style="background: #f8fafc; font-weight: bold;">
                <td style="text-align: center;">III</td>
                <td>Chênh lệch</td>
                <td></td>
                <td></td>
                <td></td>
                <td></td>
              </tr>
              <tr>
                <td style="text-align: center;">1</td>
                <td>Số tạm ứng chi không hết phải nộp lại</td>
                <td id="advRefundDisplay" style="text-align: right; font-weight: bold;">0</td>
                <td></td>
                <td></td>
                <td></td>
              </tr>
              <tr>
                <td style="text-align: center;">2</td>
                <td>Số chi quá tạm ứng phải chi bổ sung</td>
                <td id="advAdditionalDisplay" style="text-align: right; font-weight: bold;">0</td>
                <td></td>
                <td></td>
                <td></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div style="margin-top: 14px; font-size: 13px;">
          <label for="advAmountInWords">Bằng chữ:</label>
          <input type="text" id="advAmountInWords" style="font-style: italic;">
        </div>

        <div style="display: flex; flex-wrap: wrap; gap: 24px; align-items: center; margin-top: 14px; font-size: 13px;">
          <strong>Hình thức tạm ứng:</strong>
          <label style="display: inline-flex; align-items: center; gap: 6px; font-weight: normal; margin: 0; cursor: pointer;">
            <input type="radio" name="advPaymentMethod" id="advMethodCash" value="Tiền mặt" checked style="width: auto;">
            <span>Tiền mặt</span>
          </label>
          <label style="display: inline-flex; align-items: center; gap: 6px; font-weight: normal; margin: 0; cursor: pointer;">
            <input type="radio" name="advPaymentMethod" id="advMethodTransfer" value="Chuyển khoản" style="width: auto;">
            <span>Chuyển khoản</span>
          </label>
        </div>

        <div id="advBankFields" class="hidden" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; background: #f8fafc; padding: 12px; border-radius: 4px; border: 1px solid #e2e8f0; margin-top: 12px;">
          <div class="form-group" style="margin-bottom: 0;">
            <label for="advBeneficiaryName">Tên tài khoản thụ hưởng:</label>
            <input type="text" id="advBeneficiaryName" placeholder="Họ tên chủ tài khoản">
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label for="advBankAccount">Số tài khoản:</label>
            <input type="text" id="advBankAccount" placeholder="Số tài khoản">
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label for="advBankName">Ngân hàng:</label>
            <input type="text" id="advBankName" placeholder="Tên ngân hàng">
          </div>
        </div>

        <div style="margin-top: 14px; display: flex; justify-content: flex-end;">
          <input type="text" id="advLocationDate" style="max-width: 340px; font-style: italic; text-align: right;">
        </div>

        <div style="display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-top: 18px; padding-top: 12px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 12px; font-weight: bold;">
          <div style="background: #f8fafc; padding: 8px 4px; border-radius: 4px;">GIÁM ĐỐC</div>
          <div style="background: #f8fafc; padding: 8px 4px; border-radius: 4px;">KẾ TOÁN TRƯỞNG</div>
          <div style="background: #f8fafc; padding: 8px 4px; border-radius: 4px;">KT THANH TOÁN</div>
          <div style="background: #f8fafc; padding: 8px 4px; border-radius: 4px;">TRƯỞNG BỘ PHẬN</div>
          <div style="background: #f8fafc; padding: 8px 4px; border-radius: 4px;">NGƯỜI ĐỀ NGHỊ</div>
        </div>

        <div style="display: flex; gap: 10px; margin-top: 18px;">
          <button type="submit" id="advSubmitBtn" style="background-color: #28a745; flex: 2; padding: 12px; font-size: 14px;">
            Gửi Giấy Đề Nghị Thanh Toán Tạm Ứng
          </button>
          <button type="button" id="advResetBtn" style="background-color: #17a2b8; flex: 1; padding: 12px; font-size: 14px;">
            ➕ Lập phiếu mới
          </button>
        </div>
      </form>
    `;
  }

  let expenseRowSeq = 0;

  function renderAdvanceRowFilesUI(tr, filesArray) {
    const nameDiv = tr.querySelector(".adv-row-file-names");
    if (!nameDiv) return;

    if (!filesArray || filesArray.length === 0) {
      nameDiv.innerHTML = '<span style="color: #888; font-style: italic; font-size: 11px;">Không có file</span>';
      tr._rowFiles = [];
      return;
    }

    nameDiv.innerHTML = filesArray
      .map((f, index) => {
        const safeTitle = String(f.name || "")
          .replace(/&/g, "&amp;")
          .replace(/"/g, "&quot;")
          .replace(/</g, "&lt;");
        const safeLabel = String(f.name || "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;");
        return `
          <div style="display: flex; align-items: center; justify-content: space-between; font-size: 11px; margin-bottom: 2px; background: #f1f5f9; padding: 2px 5px; border-radius: 3px;">
            <a href="javascript:void(0);" class="adv-preview-link" data-file-index="${index}" style="color: #0d6efd; text-decoration: underline; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 110px;" title="Bấm để xem: ${safeTitle}">
              📎 ${safeLabel}
            </a>
            <button type="button" class="adv-remove-file-btn" data-file-index="${index}" style="background: none; border: none; color: #dc3545; font-weight: bold; cursor: pointer; padding: 0 3px; font-size: 12px;" title="Xóa file này">×</button>
          </div>
        `;
      })
      .join("");

    tr._rowFiles = filesArray;

    nameDiv.querySelectorAll(".adv-preview-link").forEach((link) => {
      link.addEventListener("click", () => {
        const idx = Number(link.dataset.fileIndex) || 0;
        if (typeof window.openFilePreview === "function") {
          window.openFilePreview(tr._rowFiles || [], idx);
        }
      });
    });

    nameDiv.querySelectorAll(".adv-remove-file-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.fileIndex) || 0;
        let currentFiles = [];
        try {
          if (tr.dataset.filesJson) currentFiles = JSON.parse(tr.dataset.filesJson);
        } catch (_) {
          currentFiles = [];
        }
        currentFiles.splice(idx, 1);
        tr.dataset.filesJson = JSON.stringify(currentFiles);
        renderAdvanceRowFilesUI(tr, currentFiles);
      });
    });
  }

  function handleAdvanceRowFileSelect(input) {
    const tr = input.closest("tr");
    const files = input.files;
    if (!files || files.length === 0 || !tr) return;

    let existingFiles = [];
    try {
      if (tr.dataset.filesJson) existingFiles = JSON.parse(tr.dataset.filesJson);
    } catch (_) {
      existingFiles = [];
    }

    const promises = Array.from(files).map(
      (file) =>
        new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = function (e) {
            resolve({
              name: file.name,
              data: e.target.result,
              mimeType: file.type || "application/octet-stream",
              size: file.size || 0
            });
          };
          reader.readAsDataURL(file);
        })
    );

    Promise.all(promises).then((newlyLoadedFiles) => {
      const combinedFiles = [...existingFiles, ...newlyLoadedFiles];
      tr.dataset.filesJson = JSON.stringify(combinedFiles);
      renderAdvanceRowFilesUI(tr, combinedFiles);

      window.pendingDriveItems = Array.isArray(window.pendingDriveItems) ? window.pendingDriveItems : [];
      newlyLoadedFiles.forEach((f) => {
        window.pendingDriveItems.push({
          originalName: f.name,
          tempFileName: "",
          tempPath: "",
          mimeType: f.mimeType || "application/octet-stream",
          size: f.size || 0,
          dataUrl: f.data || ""
        });
      });

      input.value = "";
    });
  }

  function createExpenseRowElement(initialItem = {}) {
    expenseRowSeq += 1;
    const tr = document.createElement("tr");
    const sttText = String(expenseRowSeq);
    const descVal = initialItem.desc || "";
    const amtVal = Number(initialItem.amount || 0);
    const initialFiles = Array.isArray(initialItem.attachments) ? initialItem.attachments : [];
    tr.dataset.filesJson = JSON.stringify(initialFiles);

    tr.innerHTML = `
      <td class="adv-exp-stt" style="text-align: center;">${sttText}</td>
      <td>
        <input type="text" class="adv-exp-desc" placeholder="Ví dụ: Tiền phí công tác" value="${descVal.replace(/"/g, "&quot;")}" required>
      </td>
      <td>
        <input type="text" class="adv-exp-amount" value="${formatMoneyInput(amtVal)}" style="text-align: right;">
      </td>
      <td></td>
      <td style="text-align: center; vertical-align: middle;">
        <label style="background: #e2e8f0; color: #1e293b; padding: 5px 8px; border-radius: 4px; cursor: pointer; display: inline-block; font-size: 11px; font-weight: 550; margin-bottom: 2px;">
          📎 Chọn file
          <input type="file" multiple class="adv-row-file-input" style="display: none;">
        </label>
        <div class="adv-row-file-names" style="margin-top: 4px; text-align: left;"></div>
      </td>
      <td style="text-align: center;">
        <button type="button" class="adv-remove-exp-btn" style="background: #dc3545; color: white; border: none; padding: 4px 8px; border-radius: 4px; cursor: pointer;" title="Xóa dòng">×</button>
      </td>
    `;

    const amountInput = tr.querySelector(".adv-exp-amount");
    amountInput.addEventListener("input", () => {
      const num = parseMoneyInput(amountInput.value);
      amountInput.value = formatMoneyInput(num);
      recalculateAdvanceForm(false);
    });

    const fileInput = tr.querySelector(".adv-row-file-input");
    fileInput.addEventListener("change", () => {
      handleAdvanceRowFileSelect(fileInput);
    });

    const removeBtn = tr.querySelector(".adv-remove-exp-btn");
    removeBtn.addEventListener("click", () => {
      const tbody = document.getElementById("advExpenseRowsBody");
      if (!tbody) return;
      if (tbody.querySelectorAll("tr").length <= 1) {
        alert("Cần giữ ít nhất 1 dòng trong mục Số tiền đã chi!");
        return;
      }
      tr.remove();
      refreshExpenseRowNumbers();
      recalculateAdvanceForm(false);
    });

    renderAdvanceRowFilesUI(tr, initialFiles);
    return tr;
  }

  function refreshExpenseRowNumbers() {
    const tbody = document.getElementById("advExpenseRowsBody");
    if (!tbody) return;
    tbody.querySelectorAll("tr").forEach((tr, idx) => {
      const sttCell = tr.querySelector(".adv-exp-stt");
      if (sttCell) sttCell.textContent = String(idx + 1);
    });
  }

  function computeAdvanceTotals() {
    const prevUnspent = parseMoneyInput(document.getElementById("advPrevUnspent")?.value);
    const currentAdvance = parseMoneyInput(document.getElementById("advCurrentAdvance")?.value);
    const totalAdvance = prevUnspent + currentAdvance;

    let totalSpent = 0;
    const expenseItems = [];
    document.querySelectorAll("#advExpenseRowsBody tr").forEach((tr, idx) => {
      const desc = tr.querySelector(".adv-exp-desc")?.value.trim() || "";
      const amount = parseMoneyInput(tr.querySelector(".adv-exp-amount")?.value);
      let rowAttachments = [];
      try {
        if (tr.dataset.filesJson) rowAttachments = JSON.parse(tr.dataset.filesJson);
      } catch (_) {
        rowAttachments = [];
      }
      totalSpent += amount;
      expenseItems.push({
        stt: idx + 1,
        docNo: `TU-${idx + 1}`,
        docDate: getTodayDateStr(),
        desc,
        amount,
        note: "",
        attachments: rowAttachments
      });
    });

    const diff = totalAdvance - totalSpent;
    const refundToCompany = diff > 0 ? diff : 0;
    const additionalPayment = diff < 0 ? Math.abs(diff) : 0;
    const summaryAmount = Math.abs(diff);

    return {
      prevUnspent,
      currentAdvance,
      totalAdvance,
      totalSpent,
      refundToCompany,
      additionalPayment,
      summaryAmount,
      expenseItems
    };
  }

  function recalculateAdvanceForm(overwriteWords = false) {
    const totals = computeAdvanceTotals();

    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = formatMoneyInput(val);
    };

    setText("advTotalAdvanceDisplay", totals.totalAdvance);
    setText("advTotalSpentDisplay", totals.totalSpent);
    setText("advRefundDisplay", totals.refundToCompany);
    setText("advAdditionalDisplay", totals.additionalPayment);

    const wordsInput = document.getElementById("advAmountInWords");
    if (wordsInput) {
      if (overwriteWords || wordsInput.dataset.manualEdited !== "true" || wordsInput.value.trim() === "") {
        wordsInput.value = amountToVietnameseWords(totals.summaryAmount);
        wordsInput.dataset.manualEdited = "false";
      }
    }

    return totals;
  }

  function toggleBankFields() {
    const isTransfer = Boolean(document.getElementById("advMethodTransfer")?.checked);
    const bankBox = document.getElementById("advBankFields");
    if (!bankBox) return;
    if (isTransfer) {
      bankBox.classList.remove("hidden");
      bankBox.style.display = "grid";
    } else {
      bankBox.classList.add("hidden");
      bankBox.style.display = "none";
    }
  }
  function resetAdvanceForm() {
    const advReasonBoxReset = document.getElementById("advEditReasonBox");
    if (advReasonBoxReset) advReasonBoxReset.style.display = "none";
    const advReasonInputReset = document.getElementById("advEditReasonInput");
    if (advReasonInputReset) advReasonInputReset.value = "";
    const advGeneralTitleReset = document.getElementById("advGeneralTitle");
    if (advGeneralTitleReset) advGeneralTitleReset.value = "";
    expenseRowSeq = 0;
    window.pendingDriveItems = [];

    const recipientEl = document.getElementById("advRecipientTitle");
    if (recipientEl) recipientEl.value = "Giám đốc Công ty CP đầu tư BVN Quảng Bình";

    const activeUser = window.currentUser || JSON.parse(sessionStorage.getItem("user") || "null");
    const requesterEl = document.getElementById("advRequesterName");
    if (requesterEl) requesterEl.value = activeUser?.fullName || "";

    const deptEl = document.getElementById("advDepartment");
    if (deptEl && activeUser?.department) {
      deptEl.value = activeUser.department;
    }

    const prevInput = document.getElementById("advPrevUnspent");
    const currInput = document.getElementById("advCurrentAdvance");
    const noteInput = document.getElementById("advAdvanceNote");
    if (prevInput) prevInput.value = "0";
    if (currInput) currInput.value = "0";
    if (noteInput) noteInput.value = "";

    const expBody = document.getElementById("advExpenseRowsBody");
    if (expBody) {
      expBody.innerHTML = "";
      expBody.appendChild(createExpenseRowElement({ desc: "", amount: 0, attachments: [] }));
    }

    const cashRadio = document.getElementById("advMethodCash");
    if (cashRadio) cashRadio.checked = true;
    toggleBankFields();

    const benEl = document.getElementById("advBeneficiaryName");
    const accEl = document.getElementById("advBankAccount");
    const bankEl = document.getElementById("advBankName");
    if (benEl) benEl.value = "";
    if (accEl) accEl.value = "";
    if (bankEl) bankEl.value = "";

    const locDateEl = document.getElementById("advLocationDate");
    if (locDateEl) locDateEl.value = getDefaultLocationDateText();

    const wordsInput = document.getElementById("advAmountInWords");
    if (wordsInput) wordsInput.dataset.manualEdited = "false";

    recalculateAdvanceForm(true);
  }

  async function submitAdvanceForm(e) {
    e.preventDefault();
    const totals = recalculateAdvanceForm(false);
    const apiBase = window.API_BASE_URL || "";
    const activeUser = window.currentUser || JSON.parse(sessionStorage.getItem("user") || "{}");

    const generalTitle = document.getElementById("advGeneralTitle")?.value.trim() || "";
    const requesterName = document.getElementById("advRequesterName")?.value.trim() || "";
    const department = document.getElementById("advDepartment")?.value.trim() || activeUser?.department || "";
    const recipientTitle = document.getElementById("advRecipientTitle")?.value.trim() || "";
    const advanceNote = document.getElementById("advAdvanceNote")?.value.trim() || "";
    const locationDate = document.getElementById("advLocationDate")?.value.trim() || "";
    const paymentMethod = document.getElementById("advMethodTransfer")?.checked ? "Chuyển khoản" : "Tiền mặt";
    const beneficiaryName = document.getElementById("advBeneficiaryName")?.value.trim() || "";
    const bankAccountRaw = document.getElementById("advBankAccount")?.value.trim() || "";
    const bankName = document.getElementById("advBankName")?.value.trim() || "";
    const amountInWords = document.getElementById("advAmountInWords")?.value.trim() || amountToVietnameseWords(totals.summaryAmount);

    if (!generalTitle) {
      alert("Vui lòng nhập Tiêu đề nội dung chung!");
      const gtEl = document.getElementById("advGeneralTitle");
      if (gtEl) { gtEl.scrollIntoView({ behavior: "smooth", block: "center" }); gtEl.focus(); }
      return;
    }
    if (!requesterName || !department) {
      alert("Vui lòng nhập Họ và tên và chọn Bộ phận!");
      return;
    }

    const bankSummary =
      paymentMethod === "Chuyển khoản"
        ? [bankAccountRaw, bankName, beneficiaryName].filter(Boolean).join(" - ") || "Chuyển khoản"
        : "Tiền mặt";

    const firstExpenseDesc = totals.expenseItems.find((x) => x.desc)?.desc || "";
    const titleSuffix = generalTitle || firstExpenseDesc;
    const title = titleSuffix
      ? `Thanh toán tạm ứng - ${requesterName} (${titleSuffix})`
      : `Thanh toán tạm ứng - ${requesterName}`;

    const detailsWithAdvanceInfo = [
      {
        docNo: "I.1",
        docDate: getTodayDateStr(),
        desc: "Số tiền đã tạm ứng các kỳ trước chi chưa hết",
        amount: totals.prevUnspent,
        note: advanceNote,
        attachments: []
      },
      {
        docNo: "I.2",
        docDate: getTodayDateStr(),
        desc: "Số tiền tạm ứng kỳ này",
        amount: totals.currentAdvance,
        note: advanceNote,
        attachments: []
      },
      ...totals.expenseItems.map((item) => ({
        docNo: `II.${item.stt}`,
        docDate: item.docDate,
        desc: item.desc,
        amount: item.amount,
        note: "",
        attachments: item.attachments || []
      })),
      {
        docNo: "III.1",
        docDate: getTodayDateStr(),
        desc: "Số tạm ứng chi không hết phải nộp lại",
        amount: totals.refundToCompany,
        note: amountInWords,
        attachments: []
      },
      {
        docNo: "III.2",
        docDate: getTodayDateStr(),
        desc: "Số chi quá tạm ứng phải chi bổ sung",
        amount: totals.additionalPayment,
        note: amountInWords,
        attachments: []
      }
    ];

    const payload = {
      requestCode: document.getElementById("advRequestCode")?.value.trim() || "",
      title,
      generalTitle,
      amount: totals.totalSpent,
      costType: "Tạm ứng",
      department,
      supplierName: beneficiaryName || requesterName,
      bankAccount: bankSummary,
      description: [
        `Kính gửi: ${recipientTitle}`,
        `Người đề nghị: ${requesterName}`,
        `Hình thức: ${paymentMethod}`,
        `Tổng tạm ứng: ${totals.totalAdvance.toLocaleString("vi-VN")} | Đã chi: ${totals.totalSpent.toLocaleString("vi-VN")} | Nộp lại: ${totals.refundToCompany.toLocaleString("vi-VN")} | Chi bổ sung: ${totals.additionalPayment.toLocaleString("vi-VN")}`,
        `Bằng chữ: ${amountInWords}`,
        locationDate
      ]
        .filter(Boolean)
        .join(" | "),
      details: detailsWithAdvanceInfo,
      attachments: [],
      driveAttachments: Array.isArray(window.pendingDriveItems) ? window.pendingDriveItems : [],
      createdBy: requesterName || activeUser?.fullName || activeUser?.username || "Nhân viên"
    };

    if (editingAdvanceRequestId) {
      const reasonEl = document.getElementById("advEditReasonInput");
      const reason = (reasonEl ? reasonEl.value : "").trim();
      if (!reason) {
        alert('Vui lòng nhập lý do sửa phiếu vào ô "Lý do sửa phiếu" phía dưới form!');
        if (reasonEl) {
          reasonEl.scrollIntoView({ behavior: "smooth", block: "center" });
          reasonEl.focus();
        }
        return;
      }
      payload.editReason = reason;
    }

    const submitBtn = document.getElementById("advSubmitBtn");
    if (submitBtn) submitBtn.disabled = true;

    try {
      const url = editingAdvanceRequestId
        ? `${apiBase}/api/requests/${editingAdvanceRequestId}`
        : `${apiBase}/api/requests`;
      const method = editingAdvanceRequestId ? "PUT" : "POST";

      const authToken = sessionStorage.getItem("authToken") || "";
      const fmtDateVi = (d) => {
        if (!d) return "—";
        const dt = new Date(d);
        return isNaN(dt.getTime()) ? String(d) : dt.toLocaleDateString("vi-VN");
      };
      const sendAdvancePayload = async (bodyObj) => {
        const resp = await fetch(url, {
          method,
          headers: Object.assign(
            { "Content-Type": "application/json" },
            authToken ? { Authorization: "Bearer " + authToken } : {}
          ),
          body: JSON.stringify(bodyObj)
        });
        return { res: resp, data: await resp.json().catch(() => ({})) };
      };

      let { res, data } = await sendAdvancePayload(payload);
      const messageDiv = document.getElementById("message");

      if (res.status === 409 && data.duplicateType === "SOFT_WARNING" && data.canForceSave) {
        const lines = (Array.isArray(data.warnings) ? data.warnings : []).map((w, idx) =>
          `${idx + 1}. Mã phiếu: ${w.requestCode} | Ngày lập: ${fmtDateVi(w.submittedAt)} | Người tạo: ${w.createdBy || "—"} | Số tiền: ${Number(w.amount || 0).toLocaleString("vi-VN")} VNĐ\n   (${w.reason})`
        );
        const confirmMsg =
          "⚠️ CẢNH BÁO NGHI NGỜ TRÙNG DỮ LIỆU (30 ngày gần nhất):\n\n" +
          lines.join("\n") +
          "\n\n• Bấm [OK] để VẪN TIẾP TỤC LƯU phiếu này.\n• Bấm [Cancel] để HỦY và kiểm tra lại.";
        if (confirm(confirmMsg)) {
          ({ res, data } = await sendAdvancePayload(Object.assign({}, payload, { forceSave: true })));
        } else {
          if (messageDiv) {
            messageDiv.className = "error";
            messageDiv.innerText = "⚠️ Đã hủy lưu để kiểm tra lại phiếu nghi ngờ trùng.";
            messageDiv.style.display = "block";
          }
          return;
        }
      }

      if (res.ok) {
        if (messageDiv) {
          messageDiv.className = "success";
          messageDiv.innerText = "✅ " + (data.message || "Lưu giấy đề nghị thanh toán tạm ứng thành công!");
          messageDiv.style.display = "block";
        }
        editingAdvanceRequestId = "";
        const advReasonBoxDone = document.getElementById("advEditReasonBox");
        if (advReasonBoxDone) advReasonBoxDone.style.display = "none";
        const submitBtnEl = document.getElementById("advSubmitBtn");
        if (submitBtnEl) {
          submitBtnEl.textContent = "Gửi Giấy Đề Nghị Thanh Toán Tạm Ứng";
          submitBtnEl.style.backgroundColor = "#28a745";
          submitBtnEl.style.color = "white";
        }
        resetAdvanceForm();
        if (typeof window.loadRequests === "function") {
          await window.loadRequests();
        }
        if (messageDiv) {
          setTimeout(() => {
            messageDiv.style.display = "none";
          }, 3000);
        }
      } else if (res.status === 409 && data.duplicateType === "HARD_INVOICE") {
        const dups = Array.isArray(data.duplicates) ? data.duplicates : [];
        const detailLines = dups.map((d, idx) =>
          `${idx + 1}. Số HĐ trùng: ${d.invoiceNo} | Mã phiếu cũ: ${d.requestCode} | Ngày lập: ${fmtDateVi(d.submittedAt)} | Người tạo: ${d.createdBy || "—"} | Số tiền: ${Number(d.amount || 0).toLocaleString("vi-VN")} VNĐ`
        );
        const fullAlert = "🚫 CHẶN LƯU — PHÁT HIỆN TRÙNG SỐ HÓA ĐƠN:\n\n" + (detailLines.length ? detailLines.join("\n") : (data.error || ""));
        if (messageDiv) {
          const esc = window.escapeHtml || ((s) => String(s ?? ""));
          messageDiv.className = "error";
          messageDiv.innerHTML = "<b>🚫 " + esc(data.error || "Phát hiện trùng Số hóa đơn!") + "</b>" +
            (dups.length ? '<ul style="margin:6px 0 0 18px; padding:0; text-align:left;">' + dups.map((d) =>
              `<li>Số HĐ: <b>${esc(d.invoiceNo)}</b> — Mã phiếu: <b>${esc(d.requestCode)}</b> — Ngày lập: ${esc(fmtDateVi(d.submittedAt))} — Người tạo: ${esc(d.createdBy || "—")} — Số tiền: <b>${Number(d.amount || 0).toLocaleString("vi-VN")} VNĐ</b></li>`
            ).join("") + "</ul>" : "");
          messageDiv.style.display = "block";
          messageDiv.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        alert(fullAlert);
      } else {
        alert("Lỗi: " + (data.error || "Không thể gửi phiếu tạm ứng!"));
      }
    } catch (err) {
      console.error("Lỗi gửi phiếu tạm ứng:", err);
      alert("Không thể kết nối đến máy chủ server!");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  let editingAdvanceRequestId = "";

  function loadAdvanceRequestIntoForm(req) {
    editingAdvanceRequestId = String(req._id || req.id || "");
    window.switchCreateTemplateMode("advance");
    const advReasonBox = document.getElementById("advEditReasonBox");
    if (advReasonBox) {
      advReasonBox.style.display = "block";
      setTimeout(() => { const el = document.getElementById("advEditReasonInput"); if (el) el.focus({ preventScroll: true }); }, 50);
    }
    const advReasonInput = document.getElementById("advEditReasonInput");
    if (advReasonInput) advReasonInput.value = "";

    const selectEl = document.getElementById("templateTypeSelect");
    if (selectEl) selectEl.value = "advance";

    const submitBtn = document.getElementById("advSubmitBtn");
    if (submitBtn) {
      submitBtn.textContent = "Lưu Thay Đổi Giấy Đề Nghị Thanh Toán Tạm Ứng";
      submitBtn.style.backgroundColor = "#ffc107";
      submitBtn.style.color = "black";
    }

    const generalTitleEl = document.getElementById("advGeneralTitle");
    if (generalTitleEl) {
      const fallbackFromTitle = String(req.title || "").match(/\((.+)\)$/)?.[1] || "";
      generalTitleEl.value = String(req.generalTitle || "").trim() || fallbackFromTitle;
    }
    const requesterEl = document.getElementById("advRequesterName");
    if (requesterEl) requesterEl.value = req.createdBy || "";

    const deptEl = document.getElementById("advDepartment");
    if (deptEl && req.department) deptEl.value = req.department;

    const codeEl = document.getElementById("advRequestCode");
    if (codeEl) codeEl.value = req.requestCode || "";

    const details = Array.isArray(req.details) ? req.details : [];
    const rowI1 = details.find((d) => String(d.docNo) === "I.1");
    const rowI2 = details.find((d) => String(d.docNo) === "I.2");
    const expenseRows = details.filter((d) => String(d.docNo || "").startsWith("II."));

    const prevInput = document.getElementById("advPrevUnspent");
    const currInput = document.getElementById("advCurrentAdvance");
    const noteInput = document.getElementById("advAdvanceNote");
    if (prevInput) prevInput.value = formatMoneyInput(rowI1?.amount || 0);
    if (currInput) currInput.value = formatMoneyInput(rowI2?.amount || 0);
    if (noteInput) noteInput.value = rowI1?.note || rowI2?.note || "";

    const expBody = document.getElementById("advExpenseRowsBody");
    if (expBody) {
      expenseRowSeq = 0;
      expBody.innerHTML = "";
      if (expenseRows.length > 0) {
        expenseRows.forEach((item) => {
          expBody.appendChild(
            createExpenseRowElement({
              desc: item.desc || "",
              amount: Number(item.amount || 0),
              attachments: Array.isArray(item.attachments) ? item.attachments : []
            })
          );
        });
      } else {
        expBody.appendChild(createExpenseRowElement({ desc: "", amount: 0, attachments: [] }));
      }
      refreshExpenseRowNumbers();
    }

    const bankStr = String(req.bankAccount || "");
    if (bankStr && bankStr !== "Tiền mặt") {
      const transferRadio = document.getElementById("advMethodTransfer");
      if (transferRadio) transferRadio.checked = true;
      toggleBankFields();
      const parts = bankStr.split(" - ");
      if (document.getElementById("advBankAccount")) document.getElementById("advBankAccount").value = parts[0] || "";
      if (document.getElementById("advBankName")) document.getElementById("advBankName").value = parts[1] || "";
      if (document.getElementById("advBeneficiaryName")) document.getElementById("advBeneficiaryName").value = parts[2] || req.supplierName || "";
    } else {
      const cashRadio = document.getElementById("advMethodCash");
      if (cashRadio) cashRadio.checked = true;
      toggleBankFields();
    }

    recalculateAdvanceForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function hookEditRequestForAdvance() {
    if (typeof window.editRequest !== "function" || window.editRequest.__advHooked) return;
    const originalEditRequest = window.editRequest;
    const wrappedEditRequest = function (id) {
      const list = Array.isArray(window.allRequests) ? window.allRequests : [];
      const found = list.find(
        (r) => String(r._id || "") === String(id) || String(r.id || "") === String(id)
      );
      const isAdvanceTemplate =
        found &&
        Array.isArray(found.details) &&
        found.details.some((d) => String(d.docNo) === "I.1" || String(d.docNo) === "I.2");

      if (isAdvanceTemplate) {
        loadAdvanceRequestIntoForm(found);
        return;
      }

      window.switchCreateTemplateMode("payment");
      const selectEl = document.getElementById("templateTypeSelect");
      if (selectEl) selectEl.value = "payment";
      return originalEditRequest.apply(this, arguments);
    };
    wrappedEditRequest.__advHooked = true;
    window.editRequest = wrappedEditRequest;
  }

  window.switchCreateTemplateMode = function (mode) {
    const paymentForm = document.getElementById("paymentForm");
    const advanceSection = document.getElementById("advanceSettlementSection");
    const formTitle = document.getElementById("formTitleText");

    if (mode === "advance") {
      if (paymentForm) paymentForm.classList.add("hidden");
      if (advanceSection) advanceSection.classList.remove("hidden");
      if (formTitle) formTitle.innerText = "Giấy Đề Nghị Thanh Toán Tạm Ứng";
    } else {
      if (paymentForm) paymentForm.classList.remove("hidden");
      if (advanceSection) advanceSection.classList.add("hidden");
      if (formTitle) formTitle.innerText = "Tạo Phiếu Đề Xuất Thanh Toán";
    }
  };

  function mountAdvanceSettlementUI() {
    const createContainer = document.getElementById("createFormContainer");
    const paymentForm = document.getElementById("paymentForm");
    if (!createContainer || !paymentForm) return;
    if (document.getElementById("formTemplateSwitcher")) return;

    const switcherDiv = document.createElement("div");
    switcherDiv.id = "formTemplateSwitcher";
    switcherDiv.style.cssText =
      "background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 14px; margin-bottom: 16px; display: flex; flex-wrap: wrap; align-items: center; gap: 12px;";
    switcherDiv.innerHTML = `
      <label for="templateTypeSelect" style="margin: 0; color: #0f172a;">Chọn biểu mẫu:</label>
      <select id="templateTypeSelect" style="max-width: 340px; padding: 7px 10px; font-weight: bold;">
        <option value="payment">Phiếu đề nghị tạm ứng/thanh toán</option>
        <option value="advance">Giấy đề nghị thanh toán tạm ứng</option>
      </select>
    `;

    const advanceSection = document.createElement("div");
    advanceSection.id = "advanceSettlementSection";
    advanceSection.className = "hidden";
    advanceSection.innerHTML = buildFormHtml();

    createContainer.insertBefore(switcherDiv, createContainer.firstChild);
    paymentForm.parentNode.insertBefore(advanceSection, paymentForm.nextSibling);

    document.getElementById("templateTypeSelect").addEventListener("change", (e) => {
      window.switchCreateTemplateMode(e.target.value);
    });

    ["advPrevUnspent", "advCurrentAdvance"].forEach((id) => {
      const inp = document.getElementById(id);
      if (inp) {
        inp.addEventListener("input", () => {
          const num = parseMoneyInput(inp.value);
          inp.value = formatMoneyInput(num);
          recalculateAdvanceForm(false);
        });
      }
    });

    const wordsInput = document.getElementById("advAmountInWords");
    if (wordsInput) {
      wordsInput.addEventListener("input", () => {
        wordsInput.dataset.manualEdited = "true";
      });
    }

    document.getElementById("advAddExpenseBtn").addEventListener("click", () => {
      const tbody = document.getElementById("advExpenseRowsBody");
      if (tbody) {
        tbody.appendChild(createExpenseRowElement({ desc: "", amount: 0, attachments: [] }));
        refreshExpenseRowNumbers();
        recalculateAdvanceForm(false);
      }
    });

    document.getElementById("advMethodCash").addEventListener("change", toggleBankFields);
    document.getElementById("advMethodTransfer").addEventListener("change", toggleBankFields);
    document.getElementById("advResetBtn").addEventListener("click", () => {
      editingAdvanceRequestId = "";
      const submitBtn = document.getElementById("advSubmitBtn");
      if (submitBtn) {
        submitBtn.textContent = "Gửi Giấy Đề Nghị Thanh Toán Tạm Ứng";
        submitBtn.style.backgroundColor = "#28a745";
        submitBtn.style.color = "white";
      }
      resetAdvanceForm();
    });
    document.getElementById("advanceSettlementForm").addEventListener("submit", submitAdvanceForm);

    function isAdvanceSettlementRequest(req) {
      if (!req || !Array.isArray(req.details)) return false;
      return req.details.some(
        (d) => String(d?.docNo || "").trim() === "I.1" || String(d?.docNo || "").trim() === "I.2"
      );
    }

    function parseAdvanceRequestData(req) {
      const details = Array.isArray(req.details) ? req.details : [];
      const rowI1 = details.find((d) => String(d.docNo) === "I.1");
      const rowI2 = details.find((d) => String(d.docNo) === "I.2");
      const expenseRows = details.filter((d) => String(d.docNo || "").startsWith("II."));
      const rowIII1 = details.find((d) => String(d.docNo) === "III.1");
      const rowIII2 = details.find((d) => String(d.docNo) === "III.2");

      const prevUnspent = Number(rowI1?.amount || 0);
      const currentAdvance = Number(rowI2?.amount || 0);
      const totalAdvance = prevUnspent + currentAdvance;
      const totalSpent = expenseRows.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

      const diff = totalAdvance - totalSpent;
      const refundToCompany = rowIII1 ? Number(rowIII1.amount || 0) : diff > 0 ? diff : 0;
      const additionalPayment = rowIII2 ? Number(rowIII2.amount || 0) : diff < 0 ? Math.abs(diff) : 0;
      const diffWords =
        (additionalPayment > 0 && rowIII2?.note) ||
        (refundToCompany > 0 && rowIII1?.note) ||
        amountToVietnameseWords(Math.abs(diff));

      const descParts = String(req.description || "").split(" | ");
      const findMeta = (prefix) => {
        const hit = descParts.find((p) => p.trim().startsWith(prefix));
        return hit ? hit.trim().slice(prefix.length).trim() : "";
      };

      const recipientTitle = findMeta("Kính gửi:") || "Giám đốc Công ty CP đầu tư BVN Quảng Bình";
      const requesterName = findMeta("Người đề nghị:") || req.createdBy || "";
      const paymentMethod =
        findMeta("Hình thức:") || (String(req.bankAccount || "") === "Tiền mặt" ? "Tiền mặt" : "Chuyển khoản");
      const locationDate =
        descParts.find((p) => p.includes("ngày") && p.includes("tháng") && p.includes("năm")) ||
        getDefaultLocationDateText();

      return {
        recipientTitle,
        requesterName,
        department: req.department || "",
        advanceNote: rowI1?.note || rowI2?.note || "",
        prevUnspent,
        currentAdvance,
        totalAdvance,
        expenseRows,
        totalSpent,
        refundToCompany,
        additionalPayment,
        diffWords,
        paymentMethod,
        bankAccount: req.bankAccount || "",
        supplierName: req.supplierName || "",
        locationDate
      };
    }

    function hookShowDetailModalForAdvance() {
      if (typeof window.showDetailModal !== "function" || window.showDetailModal.__advHooked) return;
      const originalShowDetail = window.showDetailModal;

      const wrappedShowDetail = function (id) {
        const list = Array.isArray(window.allRequests) ? window.allRequests : [];
        const req = list.find(
          (r) => String(r._id || "") === String(id) || String(r.id || "") === String(id)
        );

        if (!isAdvanceSettlementRequest(req)) {
          return originalShowDetail.apply(this, arguments);
        }

        originalShowDetail.apply(this, arguments);

        const modalContent = document.getElementById("modalBodyContent");
        if (!modalContent) return;

        const parsed = parseAdvanceRequestData(req);
        const isCash = parsed.paymentMethod.toLowerCase().includes("tiền mặt");

        let expenseRowsHtml = "";
        parsed.expenseRows.forEach((item, idx) => {
          const rowFiles = Array.isArray(item.attachments) ? item.attachments : [];
          let fileHtml = '<span style="color: #888; font-style: italic; font-size: 11px;">Không có file</span>';
          if (rowFiles.length > 0) {
            const encoded = encodeURIComponent(JSON.stringify(rowFiles));
            fileHtml = `<button type="button" onclick="openFilePreview(JSON.parse(decodeURIComponent('${encoded}')))" style="background: #e9ecef; border: 1px solid #ced4da; padding: 3px 8px; border-radius: 12px; cursor: pointer; font-size: 11px; font-weight: bold; color: #0d6efd;">📎 ${rowFiles.length} file</button>`;
          }
          expenseRowsHtml += `
            <tr>
              <td style="text-align: center;">${idx + 1}</td>
              <td>${item.desc || ""}</td>
              <td style="text-align: right;">${Number(item.amount || 0).toLocaleString("vi-VN")}</td>
              <td></td>
              <td style="text-align: center;">${fileHtml}</td>
            </tr>
          `;
        });

        const bankExtraHtml = !isCash
          ? `<div style="margin-top: 6px; font-size: 13px;"><strong>Thông tin chuyển khoản:</strong> ${parsed.bankAccount}</div>`
          : "";

        const customHeaderAndTableHtml = `
          <div style="margin-bottom: 12px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span style="font-weight: bold; font-size: 13px; color: #333;">CÔNG TY CP ĐẦU TƯ BVN QUẢNG BÌNH</span>
              <span style="font-size: 12px; color: #007bff; font-weight: bold;">Số phiếu: ${req.requestCode || ""}</span>
            </div>
            <h3 style="margin: 6px 0 12px 0; text-align: center; color: #0f172a; font-size: 18px;">GIẤY ĐỀ NGHỊ THANH TOÁN TẠM ỨNG</h3>
            <p style="margin: 4px 0;"><strong>Kính gửi:</strong> ${parsed.recipientTitle}</p>
            <p style="margin: 4px 0;"><strong>Họ và tên:</strong> ${parsed.requesterName} &nbsp;|&nbsp; <strong>Công tác tại bộ phận:</strong> ${parsed.department}</p>
            <p style="margin: 4px 0;"><strong>Trạng thái hiện tại:</strong> ${req.status || ""}</p>
            <div style="margin: 10px 0 6px 0; font-weight: 600; color: #0f172a;">Đề nghị thanh toán tạm ứng các khoản sau:</div>
          </div>

          <table class="detail-table" style="width: 100%; border-collapse: collapse;" border="1">
            <thead>
              <tr style="background: #0d6efd; color: white;">
                <th style="padding: 6px; width: 8%; text-align: center;">STT</th>
                <th style="padding: 6px; width: 40%;">Diễn giải</th>
                <th style="padding: 6px; width: 18%; text-align: right;">Số tiền đề nghị</th>
                <th style="padding: 6px; width: 16%; text-align: right;">Số tiền duyệt</th>
                <th style="padding: 6px; width: 18%; text-align: center;">File đính kèm / Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              <tr style="background: #f8fafc; font-weight: bold;">
                <td style="text-align: center;">I</td>
                <td>Số tiền đã tạm ứng</td>
                <td style="text-align: right;">${parsed.totalAdvance.toLocaleString("vi-VN")}</td>
                <td></td>
                <td rowspan="3" style="text-align: center;">${parsed.advanceNote || ""}</td>
              </tr>
              <tr>
                <td style="text-align: center;">1</td>
                <td>Số tiền đã tạm ứng các kỳ trước chi chưa hết</td>
                <td style="text-align: right;">${parsed.prevUnspent.toLocaleString("vi-VN")}</td>
                <td></td>
              </tr>
              <tr>
                <td style="text-align: center;">2</td>
                <td>Số tiền tạm ứng kỳ này</td>
                <td style="text-align: right;">${parsed.currentAdvance.toLocaleString("vi-VN")}</td>
                <td></td>
              </tr>

              <tr style="background: #f8fafc; font-weight: bold;">
                <td style="text-align: center;">II</td>
                <td>Số tiền đã chi</td>
                <td style="text-align: right;">${parsed.totalSpent.toLocaleString("vi-VN")}</td>
                <td></td>
                <td></td>
              </tr>
              ${expenseRowsHtml}

              <tr style="background: #f8fafc; font-weight: bold;">
                <td style="text-align: center;">III</td>
                <td>Chênh lệch</td>
                <td></td>
                <td></td>
                <td></td>
              </tr>
              <tr>
                <td style="text-align: center;">1</td>
                <td>Số tạm ứng chi không hết phải nộp lại</td>
                <td style="text-align: right; font-weight: bold;">${parsed.refundToCompany.toLocaleString("vi-VN")}</td>
                <td></td>
                <td></td>
              </tr>
              <tr>
                <td style="text-align: center;">2</td>
                <td>Số chi quá tạm ứng phải chi bổ sung</td>
                <td style="text-align: right; font-weight: bold;">${parsed.additionalPayment.toLocaleString("vi-VN")}</td>
                <td></td>
                <td></td>
              </tr>
            </tbody>
          </table>

          <div style="margin-top: 12px; font-size: 13px; line-height: 1.6;">
            <div><strong>Bằng chữ:</strong> <i>${parsed.diffWords}</i></div>
            <div>
              <strong>Hình thức tạm ứng:</strong>
              &nbsp; ${isCash ? "☑" : "☐"} Tiền mặt
              &nbsp;&nbsp;&nbsp; ${!isCash ? "☑" : "☐"} Chuyển khoản
            </div>
            ${bankExtraHtml}
            <div style="text-align: right; font-style: italic; margin-top: 4px;">${parsed.locationDate}</div>
          </div>
        `;

        const children = Array.from(modalContent.children);
        const paidPendingBanner = modalContent.querySelector("#paidPendingApprovalBanner");
        const paymentOrderBanner = modalContent.querySelector("#paymentOrderWarningBanner");
        const approvalSection = children.length > 3 ? children[children.length - 1] : null;
        modalContent.innerHTML = customHeaderAndTableHtml;
        if (paymentOrderBanner) modalContent.insertBefore(paymentOrderBanner, modalContent.firstChild);
        if (paidPendingBanner) modalContent.insertBefore(paidPendingBanner, modalContent.firstChild);
        const postBox = buildPostSettlementModalBox(req);
        if (postBox) modalContent.appendChild(postBox);
        if (approvalSection && approvalSection.tagName === "DIV" && approvalSection.querySelector("button, textarea, input")) {
          modalContent.appendChild(approvalSection);
        }
      };

      wrappedShowDetail.__advHooked = true;
      window.showDetailModal = wrappedShowDetail;
    }

    function hookPrintRequestForAdvance() {
      if (typeof window.printRequest !== "function" || window.printRequest.__advHooked) return;
      const originalPrintRequest = window.printRequest;

      const wrappedPrintRequest = async function (id) {
        const list = Array.isArray(window.allRequests) ? window.allRequests : [];
        const req = list.find(
          (r) => String(r._id || "") === String(id) || String(r.id || "") === String(id)
        );

        if (!isAdvanceSettlementRequest(req)) {
          return originalPrintRequest.apply(this, arguments);
        }

        const parsed = parseAdvanceRequestData(req);
        const isCash = parsed.paymentMethod.toLowerCase().includes("tiền mặt");
        const rawStatus = String(req.status || "");
        const statusLower = rawStatus.toLowerCase();
        const isRejected = statusLower.includes("từ chối");
        const isCompleted =
          !isRejected &&
          (statusLower.includes("hoàn tất") ||
            statusLower.includes("đã thanh toán") ||
            rawStatus.includes("5."));
        const isKyThuat = isTechDepartment(parsed.department);

        // Khớp mốc approvedLevel với index.html (chỉ phòng kỹ thuật mới có bước PGĐ SX)
        let approvedLevel = 0;
        if (isCompleted) approvedLevel = 5;
        else if (rawStatus.includes("4. Chờ Giám đốc")) approvedLevel = isKyThuat ? 4 : 3;
        else if (rawStatus.includes("4. Chờ Phó GĐ")) approvedLevel = 3;
        else if (rawStatus.includes("3. Chờ Kế toán trưởng")) approvedLevel = 2;
        else if (rawStatus.includes("2. Chờ KT Thanh toán")) approvedLevel = 1;
        if (!Array.isArray(window.allUsersCache) || window.allUsersCache.length === 0) {
          try {
            const apiBase = window.API_BASE_URL || "";
            const authToken = sessionStorage.getItem("authToken") || "";
        const resUsers = await fetch(`${apiBase}/api/users`, {
          headers: authToken ? { Authorization: "Bearer " + authToken } : {}
        });
            if (resUsers.ok) {
              const fetched = await resUsers.json();
              if (Array.isArray(fetched)) {
                window.allUsersCache = fetched;
              }
            }
          } catch (e) {
            console.error("Lỗi tải danh sách nhân sự khi in phiếu tạm ứng:", e);
          }
        }

        const usersList = Array.isArray(window.allUsersCache) ? window.allUsersCache : [];

        // Người quản lý trực tiếp theo managerId của người lập phiếu
        const creatorKey = String(req?.createdBy || "").trim().toLowerCase();
        const creatorUser = usersList.find(
          (u) =>
            String(u.username || "").trim().toLowerCase() === creatorKey ||
            String(u.fullName || "").trim().toLowerCase() === creatorKey
        );
        const mgrUsername = String(creatorUser?.managerId || "").trim().toLowerCase();
        const foundMgr = mgrUsername
          ? usersList.find((u) => String(u.username || "").trim().toLowerCase() === mgrUsername)
          : null;

        // Tra cứu nhân sự theo khai báo chức danh / role
        let foundTBP = usersList.find((u) => {
          const r = String(u.role || "").toLowerCase();
          const d = String(u.department || "").toLowerCase();
          const reqDept = String(parsed.department || "").toLowerCase();
          const isTbp = r === "tbp" || r === "truong_bo_phan";
          const deptMatch = d && reqDept && (d.includes(reqDept) || reqDept.includes(d));
          return isTbp && deptMatch;
        });
        if (!foundTBP) {
          foundTBP = usersList.find((u) => {
            const r = String(u.role || "").toLowerCase();
            return r === "tbp" || r === "truong_bo_phan";
          });
        }

        const foundKT = usersList.find((u) => {
          const r = String(u.role || "").toLowerCase();
          return r.includes("kt_thanhtoan") || r.includes("thanhtoan");
        });
        const foundKTT = usersList.find((u) => {
          const r = String(u.role || "").toLowerCase();
          return r.includes("ktt") || r.includes("kt_truong");
        });
        const foundPGD = usersList.find((u) => {
          const r = String(u.role || "").toLowerCase();
          return r.includes("pgd_sx") || r.includes("pgdsx") || r.includes("pho_giam_doc") || r.includes("pgd");
        });
        const foundGD = usersList.find((u) => {
          const r = String(u.role || "").toLowerCase();
          return r.includes("giam_doc") || r.includes("giamdoc");
        });

        const nameNV = parsed.requesterName || "";
        const nameTBP =
          req.tbpApproverName ||
          (foundMgr ? foundMgr.fullName : "") ||
          (foundTBP ? foundTBP.fullName : "");
        const nameKT = foundKT ? foundKT.fullName : "";
        const nameKTT = foundKTT ? foundKTT.fullName : "";
        const namePGD = foundPGD ? foundPGD.fullName : "";
        const nameGD = foundGD ? foundGD.fullName : "";

        const formatDateTimeVN = (val) => {
          if (!val) return "";
          const d = new Date(val);
          if (Number.isNaN(d.getTime())) return String(val);
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, "0");
          const dd = String(d.getDate()).padStart(2, "0");
          const hh = String(d.getHours()).padStart(2, "0");
          const min = String(d.getMinutes()).padStart(2, "0");
          return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
        };

        const historyList = Array.isArray(req.approvalHistory)
          ? req.approvalHistory
          : Array.isArray(req.history)
            ? req.history
            : Array.isArray(req.logs)
              ? req.logs
              : [];

        const findHistoryTime = (keywords) => {
          const matched = historyList.find((h) => {
            const text = `${h.step || ""} ${h.role || ""} ${h.roleName || ""} ${h.action || ""} ${h.status || ""}`.toLowerCase();
            return keywords.some((k) => text.includes(k));
          });
          return matched
            ? matched.time || matched.timestamp || matched.approvedAt || matched.createdAt || matched.date || ""
            : "";
        };

        const submittedRaw = req.submittedAt || req.createdAt || "";
        const t1Time = formatDateTimeVN(submittedRaw);
        const t2Time = formatDateTimeVN(
          req.tbpApprovedAt || req.tbpAt || req.approvedAtTBP || findHistoryTime(["tbp", "trưởng bộ phận", "truong_bo_phan"])
        );
        const t3Time = formatDateTimeVN(
          req.ktApprovedAt || req.ktThanhToanAt || req.paidDate || findHistoryTime(["kt thanh toán", "kt_thanhtoan", "thanhtoan"])
        );
        const t4Time = formatDateTimeVN(
          req.kttApprovedAt || req.kttAt || req.approvedAtKTT || findHistoryTime(["kế toán trưởng", "ktt", "kt_truong"])
        );
        const t5Time = formatDateTimeVN(
          req.pgdApprovedAt || req.pgdAt || req.approvedAtPGD || findHistoryTime(["pgd", "phó giám đốc", "pgd_sx"])
        );
        const t6Time = formatDateTimeVN(
          req.gdApprovedAt || req.gdAt || req.approvedAtGD || req.completedAt || findHistoryTime(["giám đốc", "giam_doc"])
        );

        let rejectedStep = "";
        if (isRejected) {
          if (statusLower.includes("giám đốc") || statusLower.includes("giam_doc")) rejectedStep = "gd";
          else if (statusLower.includes("phó giám đốc") || statusLower.includes("pgd")) rejectedStep = "pgd";
          else if (statusLower.includes("kế toán trưởng") || statusLower.includes("ktt")) rejectedStep = "ktt";
          else if (statusLower.includes("kế toán thanh toán") || statusLower.includes("kt thanh toán")) rejectedStep = "kt";
          else rejectedStep = "tbp";
        }

        const renderSignHtml = ({ approved, rejected, labelApproved, labelPending, timeStr }) => {
          if (rejected) {
            return `<span style="color:#dc3545; font-weight:bold;">❌ Từ chối</span>${timeStr ? `<br><span style="font-size:10px; color:#555;">${timeStr}</span>` : ""}`;
          }
          if (approved) {
            return `✅ ${labelApproved}${timeStr ? `<br><span style="font-size:10px; color:#555;">${timeStr}</span>` : ""}`;
          }
          return `<span style="color:#888; font-style:italic;">${labelPending}</span>`;
        };

        const s1Sign = renderSignHtml({
          approved: true,
          rejected: false,
          labelApproved: "Đã lập",
          labelPending: "Chờ lập",
          timeStr: t1Time
        });
        const s2Sign = renderSignHtml({
          approved: approvedLevel >= 1 && rejectedStep !== "tbp",
          rejected: rejectedStep === "tbp",
          labelApproved: "Đã duyệt",
          labelPending: "Chờ duyệt",
          timeStr: t2Time
        });
        const s3Sign = renderSignHtml({
          approved: (approvedLevel >= 2 || req.paidStatus === "Đã thanh toán") && rejectedStep !== "kt",
          rejected: rejectedStep === "kt",
          labelApproved: "Đã kiểm tra",
          labelPending: "Chờ kiểm tra",
          timeStr: t3Time
        });
        const s4Sign = renderSignHtml({
          approved: approvedLevel >= 3 && rejectedStep !== "ktt",
          rejected: rejectedStep === "ktt",
          labelApproved: "Đã duyệt",
          labelPending: "Chờ duyệt",
          timeStr: t4Time
        });
        const s5Sign = renderSignHtml({
          approved: approvedLevel >= 4 && rejectedStep !== "pgd",
          rejected: rejectedStep === "pgd",
          labelApproved: "Đã duyệt",
          labelPending: "Chờ duyệt",
          timeStr: t5Time
        });
        const s6Sign = renderSignHtml({
          approved: approvedLevel >= 5 && rejectedStep !== "gd",
          rejected: rejectedStep === "gd",
          labelApproved: "Đã duyệt",
          labelPending: "Chờ duyệt",
          timeStr: t6Time
        });

        let expenseRowsHtml = "";
        parsed.expenseRows.forEach((item, idx) => {
          expenseRowsHtml += `
            <tr>
              <td style="text-align: center;">${idx + 1}</td>
              <td>${item.desc || ""}</td>
              <td style="text-align: right;">${Number(item.amount || 0).toLocaleString("vi-VN")}</td>
              <td></td>
              <td>${item.note || ""}</td>
            </tr>
          `;
        });

        const bankLineHtml = !isCash
          ? `<div style="margin-top: 4px;"><b>Thông tin chuyển khoản:</b> ${parsed.bankAccount}</div>`
          : "";

        const signaturesHtml = `
          <div>
            <div class="sig-role">Người lập phiếu</div>
            <div class="sig-sub">(Ký, ghi rõ họ tên)</div>
            <div class="sig-name"><b>${nameNV}</b><br>${s1Sign}</div>
          </div>
          <div>
            <div class="sig-role">Trưởng Bộ Phận</div>
            <div class="sig-sub">(Ký, ghi rõ họ tên)</div>
            <div class="sig-name"><b>${nameTBP}</b><br>${s2Sign}</div>
          </div>
          <div>
            <div class="sig-role">Kế Toán Thanh Toán</div>
            <div class="sig-sub">(Ký, ghi rõ họ tên)</div>
            <div class="sig-name"><b>${nameKT}</b><br>${s3Sign}</div>
          </div>
          <div>
            <div class="sig-role">Kế Toán Trưởng</div>
            <div class="sig-sub">(Ký, ghi rõ họ tên)</div>
            <div class="sig-name"><b>${nameKTT}</b><br>${s4Sign}</div>
          </div>
          ${isKyThuat
            ? `
          <div>
            <div class="sig-role">Phó Giám Đốc</div>
            <div class="sig-sub">(Ký, ghi rõ họ tên)</div>
            <div class="sig-name"><b>${namePGD}</b><br>${s5Sign}</div>
          </div>
            `
            : ""
          }
          <div>
            <div class="sig-role">Giám Đốc</div>
            <div class="sig-sub">(Ký, đóng dấu)</div>
            <div class="sig-name"><b>${nameGD}</b><br>${s6Sign}</div>
          </div>
        `;

        const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Giấy Đề Nghị Thanh Toán Tạm Ứng - ${req.requestCode || ""}</title>
  <style>
    body { font-family: "Times New Roman", Times, serif; font-size: 13.5px; margin: 28px 36px; color: #000; }
    .top-bar { display: flex; justify-content: space-between; font-weight: bold; font-size: 13px; margin-bottom: 10px; }
    .title-block { text-align: center; margin: 10px 0 16px 0; }
    .title-block h2 { margin: 0; font-size: 18px; letter-spacing: 0.3px; }
    .meta { line-height: 1.7; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
    th, td { border: 1px solid #000; padding: 6px 8px; font-size: 13px; }
    th { text-align: center; font-weight: bold; }
    .bold-row td { font-weight: bold; }
    .bottom-info { line-height: 1.8; margin-top: 8px; }
    .date-line { text-align: right; font-style: italic; margin: 10px 0 16px 0; }
    .signatures { display: flex; justify-content: space-between; text-align: center; margin-top: 20px; page-break-inside: avoid; }
    .signatures > div { flex: 1; padding: 0 4px; }
    .sig-role { font-weight: bold; font-size: 11.5px; }
    .sig-sub { font-size: 10px; margin-top: 2px; }
    .sig-name { margin-top: 24px; font-size: 10.5px; line-height: 1.4; }
  </style>
</head>
<body>
  <div class="top-bar">
    <span>CÔNG TY CP ĐẦU TƯ BVN QUẢNG BÌNH</span>
    <span>Số phiếu: ${req.requestCode || ""}</span>
  </div>

  <div class="title-block">
    <h2>GIẤY ĐỀ NGHỊ THANH TOÁN TẠM ỨNG</h2>
  </div>

  <div class="meta">
    <div><b>Kính gửi:</b> ${parsed.recipientTitle}</div>
    <div style="display: flex; justify-content: space-between; gap: 20px;">
      <span><b>Họ và tên:</b> ${parsed.requesterName}</span>
      <span><b>Công tác tại bộ phận:</b> ${parsed.department}</span>
    </div>
    <div style="margin-top: 4px; font-weight: normal; text-align: left;">
      Đề nghị thanh toán tạm ứng các khoản sau:
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width: 7%;">STT</th>
        <th style="width: 41%;">Diễn giải</th>
        <th style="width: 18%;">Số tiền đề nghị</th>
        <th style="width: 16%;">Số tiền duyệt</th>
        <th style="width: 18%;">Ghi chú</th>
      </tr>
    </thead>
    <tbody>
      <tr class="bold-row">
        <td style="text-align: center;">I</td>
        <td>Số tiền đã tạm ứng</td>
        <td style="text-align: right;">${parsed.totalAdvance.toLocaleString("vi-VN")}</td>
        <td></td>
        <td rowspan="3" style="font-weight: normal; vertical-align: middle; text-align: center;">${parsed.advanceNote || ""}</td>
      </tr>
      <tr>
        <td style="text-align: center;">1</td>
        <td>Số tiền đã tạm ứng các kỳ trước chi chưa hết</td>
        <td style="text-align: right;">${parsed.prevUnspent.toLocaleString("vi-VN")}</td>
        <td></td>
      </tr>
      <tr>
        <td style="text-align: center;">2</td>
        <td>Số tiền tạm ứng kỳ này</td>
        <td style="text-align: right;">${parsed.currentAdvance.toLocaleString("vi-VN")}</td>
        <td></td>
      </tr>

      <tr class="bold-row">
        <td style="text-align: center;">II</td>
        <td>Số tiền đã chi</td>
        <td style="text-align: right;">${parsed.totalSpent.toLocaleString("vi-VN")}</td>
        <td></td>
        <td></td>
      </tr>
      ${expenseRowsHtml}

      <tr class="bold-row">
        <td style="text-align: center;">III</td>
        <td>Chênh lệch</td>
        <td></td>
        <td></td>
        <td></td>
      </tr>
      <tr>
        <td style="text-align: center;">1</td>
        <td>Số tạm ứng chi không hết phải nộp lại</td>
        <td style="text-align: right; font-weight: bold;">${parsed.refundToCompany.toLocaleString("vi-VN")}</td>
        <td></td>
        <td></td>
      </tr>
      <tr>
        <td style="text-align: center;">2</td>
        <td>Số chi quá tạm ứng phải chi bổ sung</td>
        <td style="text-align: right; font-weight: bold;">${parsed.additionalPayment.toLocaleString("vi-VN")}</td>
        <td></td>
        <td></td>
      </tr>
    </tbody>
  </table>

  <div class="bottom-info">
    <div><b>Bằng chữ:</b> <i>${parsed.diffWords}</i></div>
    <div>
      <b>Hình thức tạm ứng:</b>
      &nbsp;&nbsp; ${isCash ? "☑" : "☐"} Tiền mặt
      &nbsp;&nbsp;&nbsp;&nbsp; ${!isCash ? "☑" : "☐"} Chuyển khoản
    </div>
    ${bankLineHtml}
  </div>

  <div class="date-line">${parsed.locationDate}</div>

  <div class="signatures">
    ${signaturesHtml}
  </div>

  <script>window.onload = function() { window.print(); window.close(); };<\/script>
</body>
</html>`;

        const printWin = window.open("", "_blank");
        if (printWin) {
          printWin.document.write(htmlContent);
          printWin.document.close();
        }
      };

      wrappedPrintRequest.__advHooked = true;
      window.printRequest = wrappedPrintRequest;
    }

    hookEditRequestForAdvance();
    hookShowDetailModalForAdvance();
    hookPrintRequestForAdvance();
    hookRenderRequestsForAdvance();
    resetAdvanceForm();
  }

  const POST_SETTLEMENT_OPTIONS = {
    chi_bo_sung: {
      selectLabel: "Chi bổ sung",
      donePrefix: "Chi bổ sung"
    },
    nop_lai: {
      selectLabel: "Nộp lại khoản chi không hết",
      donePrefix: "Nộp lại"
    },
    bu_tru_ky_sau: {
      selectLabel: "Bù trừ với quyết toán kỳ sau",
      donePrefix: "Bù trừ kỳ sau"
    }
  };

  function formatDateDisplayVn(dateStr) {
    if (!dateStr) return "";
    const parts = String(dateStr).split("T")[0].split("-");
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return String(dateStr);
  }

  function isPaymentAccountantUser() {
    const u = window.currentUser || JSON.parse(sessionStorage.getItem("user") || "{}");
    const role = String(u?.role || u?.position || "").toLowerCase();
    return (
      role.includes("kt_thanhtoan") ||
      role.includes("ke_toan_thanh_toan") ||
      role.includes("kế toán thanh toán")
    );
  }

  function isApprovedForPostSettlement(req) {
    const rawStatus = String(req?.status || "");
    const lower = rawStatus.toLowerCase();
    if (lower.includes("từ chối")) return false;
    return (
      lower.includes("hoàn tất") ||
      lower.includes("đã thanh toán") ||
      lower.includes("đã quyết toán") ||
      rawStatus.includes("5.")
    );
  }

  function formatPostSettlementStatusText(req) {
    const type = String(req?.postSettlementType || "").trim();
    const cfg = POST_SETTLEMENT_OPTIONS[type];
    if (!cfg) return "";

    const dateFormatted = formatDateDisplayVn(req?.postSettlementDate);
    return dateFormatted ? `${cfg.donePrefix} (${dateFormatted})` : cfg.donePrefix;
  }

  async function savePostSettlementStatus(reqId, selectId, dateId, noteId, btnEl) {
    const sel = document.getElementById(selectId);
    const dateInp = document.getElementById(dateId);
    const noteInp = document.getElementById(noteId);

    const chosen = sel ? sel.value : "";
    const actionDate = dateInp && dateInp.value ? dateInp.value : getTodayDateStr();
    const noteVal = noteInp ? noteInp.value.trim() : "";

    if (!chosen || !POST_SETTLEMENT_OPTIONS[chosen]) {
      alert("Vui lòng chọn trạng thái xử lý sau duyệt!");
      return;
    }

    const list = Array.isArray(window.allRequests) ? window.allRequests : [];
    const req = list.find(
      (r) => String(r._id || "") === String(reqId) || String(r.id || "") === String(reqId)
    );
    if (!req) return;

    const u = window.currentUser || JSON.parse(sessionStorage.getItem("user") || "{}");
    const updatedBy = u?.fullName || u?.username || "KT Thanh toán";
    const apiBase = window.API_BASE_URL || "";

    const statusText = formatPostSettlementStatusText({
      postSettlementType: chosen,
      postSettlementDate: actionDate
    });
    const summaryLine = noteVal ? `${statusText} - ${noteVal}` : statusText;

    const payload = {
      type: chosen,
      date: actionDate,
      note: noteVal,
      summaryLine
    };

    if (btnEl) btnEl.disabled = true;
    try {
      const authToken = sessionStorage.getItem("authToken") || "";
      const res = await fetch(`${apiBase}/api/requests/${reqId}/post-settlement`, {
        method: "PUT",
        headers: Object.assign(
          { "Content-Type": "application/json" },
          authToken ? { Authorization: "Bearer " + authToken } : {}
        ),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        alert("Lỗi cập nhật: " + (data.error || "Không thể lưu trạng thái sau duyệt"));
        return;
      }
      if (typeof window.loadRequests === "function") {
        await window.loadRequests();
      }
      alert("Đã cập nhật: " + statusText);
    } catch (err) {
      console.error("Lỗi lưu trạng thái sau duyệt:", err);
      alert("Không thể kết nối đến máy chủ server!");
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  function buildPostSettlementModalBox(req) {
    if (!isApprovedForPostSettlement(req)) return null;

    const reqId = String(req._id || req.id || "");
    const currentType = String(req.postSettlementType || "");
    const currentDate = req.postSettlementDate
      ? String(req.postSettlementDate).split("T")[0]
      : getTodayDateStr();
    const currentNote = String(req.postSettlementNote || "");
    const statusText = formatPostSettlementStatusText(req);
    const canEdit = isPaymentAccountantUser();

    const box = document.createElement("div");
    box.style.cssText =
      "margin-top: 14px; padding: 12px; border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; font-size: 13px;";

    const infoHtml = statusText
      ? `<div style="margin-bottom: 8px; color: #0f5132; font-weight: bold;">Trạng thái hiện tại: ${statusText}${req.postSettlementNote ? ` — <i>${req.postSettlementNote}</i>` : ""}</div>`
      : `<div style="margin-bottom: 8px; color: #664d03; font-style: italic;">Chưa cập nhật trạng thái sau duyệt</div>`;

    if (!canEdit) {
      box.innerHTML = `<div style="font-weight: bold; margin-bottom: 4px; color: #0f172a;">Xử lý sau duyệt quyết toán</div>${infoHtml}`;
      return box;
    }

    const selId = `advPostType_${reqId}`;
    const dateId = `advPostDate_${reqId}`;
    const noteId = `advPostNote_${reqId}`;
    const btnId = `advPostSaveBtn_${reqId}`;

    box.innerHTML = `
      <div style="font-weight: bold; margin-bottom: 6px; color: #0f172a;">Xử lý sau duyệt quyết toán (KT Thanh toán)</div>
      ${infoHtml}
      <div style="display: grid; grid-template-columns: 1fr 165px; gap: 8px; margin-bottom: 8px;">
        <select id="${selId}" style="padding: 6px 8px;">
          <option value="">-- Chọn trạng thái xử lý --</option>
          <option value="chi_bo_sung" ${currentType === "chi_bo_sung" ? "selected" : ""}>Chi bổ sung</option>
          <option value="nop_lai" ${currentType === "nop_lai" ? "selected" : ""}>Nộp lại khoản chi không hết</option>
          <option value="bu_tru_ky_sau" ${currentType === "bu_tru_ky_sau" ? "selected" : ""}>Bù trừ với quyết toán kỳ sau</option>
        </select>
        <input type="date" id="${dateId}" value="${currentDate}" style="padding: 6px 8px;">
      </div>
      <div style="display: flex; gap: 8px; align-items: center;">
        <input type="text" id="${noteId}" value="${currentNote.replace(/"/g, "&quot;")}" placeholder="Ghi chú thêm (nếu có)..." style="flex: 1; padding: 6px 8px;">
        <button type="button" id="${btnId}" style="background: #0d6efd; color: white; border: none; padding: 7px 12px; border-radius: 4px; cursor: pointer; font-weight: bold; white-space: nowrap;">
          Lưu trạng thái
        </button>
      </div>
    `;

    setTimeout(() => {
      const btn = document.getElementById(btnId);
      if (btn) {
        btn.addEventListener("click", () => savePostSettlementStatus(reqId, selId, dateId, noteId, btn));
      }
    }, 0);

    return box;
  }

  function hookRenderRequestsForAdvance() {
    if (typeof window.renderRequests !== "function" || window.renderRequests.__advHooked) return;
    const originalRenderRequests = window.renderRequests;

    const wrappedRenderRequests = function () {
      const res = originalRenderRequests.apply(this, arguments);
      const list = Array.isArray(window.allRequests) ? window.allRequests : [];
      const tbody = document.querySelector("#requestsTable tbody, table tbody");
      if (!tbody || list.length === 0) return res;

      tbody.querySelectorAll("tr").forEach((tr) => {
        const codeCell = tr.cells?.[0];
        const resultCell = tr.cells?.[6];
        if (!codeCell || !resultCell) return;

        const codeText = codeCell.textContent.trim().split(/\s+/)[0];
        const req = list.find((r) => String(r.requestCode || "").trim() === codeText);
        if (!isAdvanceSettlementRequest(req)) return;

        const rawStatus = String(req.status || "");
        const isRejected = rawStatus.toLowerCase().includes("từ chối");

        if (isRejected) {
          resultCell.innerHTML = `<span style="background:#f8d7da; color:#842029; padding:4px 8px; border-radius:12px; font-size:11px; font-weight:bold; display:inline-block;">❌ Từ chối</span>`;
          return;
        }

        if (!isApprovedForPostSettlement(req)) {
          resultCell.innerHTML = `<span style="background:#fff3cd; color:#664d03; padding:4px 8px; border-radius:12px; font-size:11px; font-weight:bold; display:inline-block;">⏳ Chờ duyệt</span>`;
          return;
        }

        const statusText = formatPostSettlementStatusText(req);
        const safeNote = String(req.postSettlementNote || "").replace(/"/g, "&quot;");
        const subLine = statusText
          ? `<div title="${safeNote}" style="margin:4px auto 0 auto; max-width:155px; line-height:1.3; font-size:11px; font-weight:600; color:#0f172a;">${statusText}</div>`
          : `<div style="margin:4px auto 0 auto; max-width:155px; line-height:1.3; font-size:11px; font-style:italic; color:#64748b;">Chờ KT TT cập nhật</div>`;

        resultCell.innerHTML = `
          <span style="background:#d1e7dd; color:#0f5132; padding:4px 8px; border-radius:12px; font-size:11px; font-weight:bold; display:inline-block;">✅ Đã quyết toán</span>
          ${subLine}
        `;
      });

      return res;
    };

    wrappedRenderRequests.__advHooked = true;
    window.renderRequests = wrappedRenderRequests;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountAdvanceSettlementUI);
  } else {
    mountAdvanceSettlementUI();
  }
})();