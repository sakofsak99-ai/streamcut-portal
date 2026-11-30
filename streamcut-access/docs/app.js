"use strict";

const element = (id) => document.getElementById(id);
const status = element("status");
const origin = globalThis.STREAMCUT_API_ORIGIN;

function notify(message, error = false) {
    status.textContent = message;
    status.dataset.error = String(error);
    status.hidden = !message;
}

async function api(path, body) {
    const options = { credentials: "include", cache: "no-store" };
    if (body !== undefined) {
        Object.assign(options, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
    }
    let response;
    try {
        response = await fetch(origin + "/api/" + path, options);
    } catch {
        throw new Error("Сервис входа недоступен. Проверь подключение и адрес API.");
    }
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error || "Ошибка обращения к серверу."), { status: response.status });
    return data;
}

function showLogin() {
    memberEpoch++;
    memberSignature = "";
    element("loading").hidden = true;
    element("login").hidden = false;
    element("account").hidden = true;
    element("admin").hidden = true;
    element("member").hidden = true;
    clearPairing();
    element("device-state").textContent = "";
    element("device-pair").hidden = true;
    element("device-unlink").hidden = true;
    element("channels").replaceChildren();
    element("jobs").replaceChildren();
    element("accounts").replaceChildren();
    clearCode();
}

function clearCode() {
    element("issued").hidden = true;
    element("issued-code").value = "";
}

async function showAccount(user) {
    memberEpoch++;
    element("loading").hidden = true;
    element("login").hidden = true;
    element("account").hidden = false;
    element("account-label").textContent = user.label;
    element("admin").hidden = user.role !== "admin";
    element("member").hidden = user.role !== "member";
    if (user.role === "admin") await refreshAccounts();
    else await refreshMember();
}

async function busy(control, action) {
    control.disabled = true;
    notify("");
    try {
        await action();
    } catch (error) {
        if (error.status === 401 && element("login").hidden) showLogin();
        notify(error.message, true);
    } finally {
        control.disabled = false;
    }
}

function days() {
    const control = element("days");
    if (!control.reportValidity()) throw new Error("Проверь срок действия кода.");
    return Number(control.value);
}

function showCode(result) {
    element("issued-heading").textContent = "Код для " + result.label;
    element("issued-code").value = result.code;
    element("issued").hidden = false;
}

function control(label, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", () => busy(button, action));
    return button;
}

async function refreshAccounts() {
    const { accounts } = await api("admin/accounts");
    const rows = accounts.map((account) => {
        const row = document.createElement("article");
        row.className = "account-row";
        const name = document.createElement("strong");
        name.textContent = account.label;
        const details = document.createElement("p");
        const expired = account.expires_at * 1000 <= Date.now();
        details.textContent = account.revoked_at ? "Доступ отозван"
            : expired ? "Код истёк"
                : "Действует до " + new Date(account.expires_at * 1000).toLocaleDateString("ru");
        const actions = document.createElement("div");
        actions.className = "actions";
        actions.append(control("Заменить код", async () => {
            if (!confirm("Заменить код и завершить сеансы этого кабинета?")) return;
            const result = await api("admin/accounts/" + account.id + "/rotate", { days: days() });
            showCode(result);
            await refreshAccounts();
        }));
        if (!account.revoked_at) actions.append(control("Отозвать доступ", async () => {
            if (!confirm("Отозвать доступ и завершить сеансы этого кабинета?")) return;
            await api("admin/accounts/" + account.id + "/revoke", {});
            clearCode();
            await refreshAccounts();
            notify("Доступ отозван.");
        }));
        row.append(name, details, actions);
        return row;
    });
    if (!rows.length) {
        const message = document.createElement("p");
        message.textContent = "Коды ещё не выдавались.";
        rows.push(message);
    }
    element("accounts").replaceChildren(...rows);
}

const jobLabels = {
    queued: "В очереди", running: "В работе", paused: "На паузе",
    done: "Готово", error: "Ошибка", cancelled: "Отменено", detached: "Телефон отвязан",
};
const stageLabels = {
    metadata: "Метаданные", live_capture: "Запись эфира", download: "Загрузка", assembling: "Сборка записи",
    scan: "Анализ", analysis: "Анализ", refine: "Анализ", rank: "Оценка", export: "Экспорт",
};
const active = new Set(["queued", "running", "paused"]);
let memberSignature = "";
let memberEpoch = 0;

function clearPairing() {
    element("pairing-code").hidden = true;
    element("pairing-value").value = "";
}

function infoRow(title, description, action = null) {
    const row = document.createElement("article");
    row.className = "account-row";
    const heading = document.createElement("strong");
    const status = document.createElement("p");
    heading.textContent = title;
    status.textContent = description;
    row.append(heading, status);
    if (action) row.append(action);
    return row;
}

async function refreshMember() {
    const epoch = memberEpoch;
    const data = await api("portal/state");
    if (epoch !== memberEpoch || element("member").hidden) return;
    const { device, channels, watches, jobs } = data;
    const signature = JSON.stringify(data);
    if (signature === memberSignature) return;
    memberSignature = signature;
    element("device-state").textContent = device ? device.label + (device.online ? " · онлайн" : " · офлайн") : "Телефон ещё не подключён.";
    element("device-pair").hidden = !!device;
    element("device-unlink").hidden = !device;
    if (device) clearPairing();
    const watched = new Map(watches.map((item) => [item.channel, item]));
    element("channels").replaceChildren(...channels.map((channel) => {
        const item = watched.get(channel);
        const status = ({ live: "В эфире", offline: "Не в эфире", error: "Ошибка проверки" })[item?.status] || "Ожидает проверки";
        const detail = [status, jobLabels[item?.job_status], stageLabels[item?.stage],
            Number.isInteger(item?.clips) ? "Клипов: " + item.clips : ""].filter(Boolean).join(" · ");
        return infoRow(channel, detail, control("Убрать", async () => {
            await api("portal/channels", { action: "remove", channel });
            await refreshMember();
        }));
    }));
    element("jobs").replaceChildren(...jobs.map((job) => {
        const message = [job.cancel_requested && active.has(job.status) ? "Запрошена отмена" : jobLabels[job.status],
            active.has(job.status) && stageLabels[job.stage],
            active.has(job.status) && typeof job.progress === "number" ? Math.round(job.progress * 100) + "%" : "",
            Number.isInteger(job.clips) ? "Клипов: " + job.clips : ""].filter(Boolean).join(" · ");
        const cancel = active.has(job.status) && !job.cancel_requested ? control("Отменить", async () => {
            await api("portal/cancel", { id: job.id });
            await refreshMember();
        }) : null;
        return infoRow(job.url, message, cancel);
    }));
}

element("device-pair").addEventListener("click", (event) => busy(event.currentTarget, async () => {
    const epoch = memberEpoch;
    const data = await api("portal/pair", {});
    if (epoch !== memberEpoch || element("member").hidden) return;
    element("pairing-value").value = data.code;
    element("pairing-code").hidden = false;
    element("pairing-value").focus();
    element("pairing-value").select();
}));

element("device-unlink").addEventListener("click", (event) => busy(event.currentTarget, async () => {
    if (!confirm("Отвязать телефон от этого кабинета?")) return;
    await api("portal/unlink", {});
    clearPairing();
    await refreshMember();
}));

element("channels-form").addEventListener("submit", (event) => {
    event.preventDefault();
    busy(event.submitter, async () => {
        const field = element("channel");
        await api("portal/channels", { action: "add", channel: field.value });
        field.value = "";
        await refreshMember();
    });
});

element("jobs-form").addEventListener("submit", (event) => {
    event.preventDefault();
    busy(event.submitter, async () => {
        const field = element("job-url");
        await api("portal/jobs", { url: field.value });
        field.value = "";
        await refreshMember();
    });
});

let polling = false;
setInterval(async () => {
    if (polling || element("member").hidden || document.hidden) return;
    polling = true;
    const epoch = memberEpoch;
    try {
        await refreshMember();
    } catch (error) {
        if (error.status === 401 && epoch === memberEpoch) showLogin();
    } finally {
        polling = false;
    }
}, 12000);

element("login-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const input = element("access-code");
    busy(event.submitter, async () => {
        await api("login", { code: input.value });
        input.value = "";
        // Confirm that Safari or another browser accepted the session cookie.
        try {
            await showAccount(await api("me"));
        } catch (error) {
            if (error.status === 401) throw new Error("Браузер не сохранил сеанс. Открой кабинет по HTTPS на его основном домене.");
            throw error;
        }
    });
});

element("logout").addEventListener("click", (event) => busy(event.currentTarget, async () => {
    await api("logout", {});
    showLogin();
}));

element("issue-form").addEventListener("submit", (event) => {
    event.preventDefault();
    busy(event.submitter, async () => {
        const field = element("label");
        const result = await api("admin/accounts", { label: field.value, days: days() });
        field.value = "";
        showCode(result);
        await refreshAccounts();
    });
});

element("copy").addEventListener("click", async () => {
    const field = element("issued-code");
    if (!field.value) return;
    try {
        await navigator.clipboard.writeText(field.value);
        notify("Код скопирован.");
    } catch {
        field.focus();
        field.select();
        notify("Код выделен. Скопируй его вручную.");
    }
});

(async () => {
    try {
        await showAccount(await api("me"));
    } catch (error) {
        showLogin();
        if (error.status !== 401) notify(error.message, true);
    }
})();
