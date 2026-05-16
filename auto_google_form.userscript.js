// ==UserScript==
// @name         Auto Google Form
// @namespace    http://tampermonkey.net/
// @version      2026-05-16
// @description  Auto fill Google Form
// @author       https://github.com/NguyenKz
// @match        https://docs.google.com/forms/*
// @match        https://forms.gle/*
// @run-at       document-idle
// @noframes
// @icon         https://www.google.com/s2/favicons?sz=64&domain=google.com
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const STORAGE_KEY = 'auto_google_form_answer_key';
    const PANEL_ID = 'auto-google-form-panel';
    const STATE = {
        collapsed: false,
        form: null,
    };

    class AnswerKeyItem {
        constructor(key, value, type = 'input') {
            this.key = key;
            this.value = value;
            this.type = type;
        }

        toJSON() {
            return {
                key: this.key,
                value: this.value,
                type: this.type,
            };
        }
    }

    class AnswerKey {
        constructor(keyItems = []) {
            this.keyItems = keyItems.map(item => {
                if (item instanceof AnswerKeyItem) {
                    return item;
                }
                return new AnswerKeyItem(item.key, item.value, item.type);
            });
        }

        static load() {
            const savedAnswerKey = unmarshalDataFromLocalStorage(STORAGE_KEY);
            if (!savedAnswerKey) {
                return new AnswerKey();
            }

            if (Array.isArray(savedAnswerKey.key_items)) {
                return new AnswerKey(savedAnswerKey.key_items);
            }

            if (Array.isArray(savedAnswerKey.keyItems)) {
                return new AnswerKey(savedAnswerKey.keyItems);
            }

            return new AnswerKey();
        }

        toJSON() {
            return {
                keyItems: this.keyItems.map(item => item.toJSON()),
            };
        }

        get(key) {
            const item = this.keyItems.find(answer => answer.key === key);
            return item ? item.value : '';
        }

        set(key, value, type) {
            const item = this.keyItems.find(answer => answer.key === key);
            if (item) {
                item.value = value;
                item.type = type;
                return;
            }
            this.keyItems.push(new AnswerKeyItem(key, value, type));
        }

        save() {
            marshalDataToLocalStorage(STORAGE_KEY, this);
        }
    }

    console.log('Auto Google Form: userscript loaded');
    init();

    function init() {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', safeRenderUI, { once: true });
            return;
        }

        safeRenderUI();
    }

    function safeRenderUI() {
        if (!document.body) {
            window.setTimeout(safeRenderUI, 100);
            return;
        }

        try {
            renderUI();
            console.log('Auto Google Form: UI rendered');
        } catch (error) {
            console.error('Auto Google Form: failed to render UI', error);
        }
    }

    function unmarshalDataFromLocalStorage(key) {
        const rawValue = localStorage.getItem(key);
        if (!rawValue) {
            return null;
        }

        try {
            return JSON.parse(rawValue);
        } catch (error) {
            console.warn('Auto Google Form: failed to parse saved answers', error);
            return null;
        }
    }

    function marshalDataToLocalStorage(key, value) {
        localStorage.setItem(key, JSON.stringify(value));
    }

    function getElementsByXPath(xpath) {
        const result = document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
        const elements = [];
        for (let index = 0; index < result.snapshotLength; index += 1) {
            elements.push(result.snapshotItem(index));
        }
        return elements;
    }

    function getElementByXPath(xpath) {
        return document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    }

    function getButtonByText(text) {
        const normalizedText = normalizeText(text);
        return getElementsByXPath('//div[@role="button"]').find(button => {
            return normalizeText(button.innerText) === normalizedText;
        }) || null;
    }

    function getParentOfItem(item) {
        let currentItem = item;
        while (currentItem && currentItem.parentElement) {
            currentItem = currentItem.parentElement;
            if (currentItem.getAttribute('role') === 'listitem') {
                return currentItem;
            }
        }
        return null;
    }

    function getParentKey(parent) {
        return getQuestionText(parent);
    }

    function getForm() {
        const radioQuestionMap = {};
        const checkboxQuestionMap = {};
        const inputQuestionMap = {};

        for (const question of getQuestionContainers()) {
            const questionText = getQuestionText(question);
            if (!questionText) {
                continue;
            }

            const radioOptions = getRadioOptions(question);
            if (radioOptions.length > 0) {
                radioQuestionMap[questionText] = radioOptions.map(option => option.text);
                continue;
            }

            const checkboxOptions = getCheckboxOptions(question);
            if (checkboxOptions.length > 0) {
                checkboxQuestionMap[questionText] = checkboxOptions.map(option => option.text);
            } else if (getTextInput(question)) {
                inputQuestionMap[questionText] = '';
            }
        }

        return {
            radio_question_map: radioQuestionMap,
            checkbox_question_map: checkboxQuestionMap,
            input_question_map: inputQuestionMap,
        };
    }

    function renderUI() {
        if (document.getElementById(PANEL_ID)) {
            return;
        }

        injectStyles();

        const panel = document.createElement('div');
        panel.id = PANEL_ID;
        panel.appendChild(createPanelHeader());
        panel.appendChild(createPanelBody());

        document.body.appendChild(panel);
        panel.addEventListener('click', handlePanelClick);
        panel.addEventListener('change', handlePanelChange);
        panel.addEventListener('input', handlePanelChange);

        scanAndRender(panel);
    }

    function createPanelHeader() {
        const header = document.createElement('div');
        header.className = 'agf-header';

        const title = document.createElement('strong');
        title.textContent = 'Auto Google Form';

        const toggleButton = createButton('-', 'toggle');
        toggleButton.className = 'agf-icon-button';
        toggleButton.title = 'Collapse';

        header.appendChild(title);
        header.appendChild(toggleButton);
        return header;
    }

    function createPanelBody() {
        const body = document.createElement('div');
        body.className = 'agf-body';

        const actions = document.createElement('div');
        actions.className = 'agf-actions';
        actions.appendChild(createButton('Scan form', 'scan'));
        actions.appendChild(createButton('Auto fill', 'fill'));
        actions.appendChild(createButton('Save', 'save'));
        actions.appendChild(createButton('Clear', 'clear'));

        const status = document.createElement('div');
        status.className = 'agf-status';
        status.textContent = 'Click "Scan form" to load questions.';

        const formButtons = document.createElement('div');
        formButtons.className = 'agf-form-buttons';

        const form = document.createElement('form');
        form.className = 'agf-form';

        body.appendChild(actions);
        body.appendChild(status);
        body.appendChild(formButtons);
        body.appendChild(form);
        return body;
    }

    function createButton(text, action) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.action = action;
        button.textContent = text;
        return button;
    }

    function handlePanelClick(event) {
        const button = event.target.closest('button[data-action]');
        if (!button) {
            return;
        }

        const panel = document.getElementById(PANEL_ID);
        const action = button.dataset.action;
        if (action === 'toggle') {
            togglePanel(panel, button);
        } else if (action === 'scan') {
            scanAndRender(panel);
        } else if (action === 'fill') {
            saveAnswersFromPanel(panel);
            const filledCount = fillFormFromAnswerKey(AnswerKey.load());
            setStatus(panel, `Filled ${filledCount} answer${filledCount === 1 ? '' : 's'}.`);
        } else if (action === 'fill-click') {
            saveAnswersFromPanel(panel);
            const filledCount = fillFormFromAnswerKey(AnswerKey.load());
            const formButton = getButtonByText(button.dataset.buttonText);
            if (!formButton) {
                setStatus(panel, `Filled ${filledCount} answer${filledCount === 1 ? '' : 's'}, but button not found.`);
                return;
            }

            setStatus(panel, `Filled ${filledCount} answer${filledCount === 1 ? '' : 's'}. Clicking "${button.dataset.buttonText}" in 1s...`);
            window.setTimeout(() => {
                formButton.click();
                window.setTimeout(() => scanAndRender(panel), 800);
            }, 1000);
        } else if (action === 'save') {
            saveAnswersFromPanel(panel);
            setStatus(panel, 'Answers saved.');
        } else if (action === 'clear') {
            localStorage.removeItem(STORAGE_KEY);
            renderQuestions(panel, STATE.form || getForm(), new AnswerKey());
            setStatus(panel, 'Saved answers cleared.');
        }
    }

    function handlePanelChange(event) {
        if (!event.target.matches('[data-question-key]')) {
            return;
        }

        saveAnswersFromPanel(document.getElementById(PANEL_ID));
    }

    function togglePanel(panel, button) {
        STATE.collapsed = !STATE.collapsed;
        panel.classList.toggle('agf-collapsed', STATE.collapsed);
        button.textContent = STATE.collapsed ? '+' : '-';
    }

    function scanAndRender(panel) {
        STATE.form = getForm();
        renderQuestions(panel, STATE.form, AnswerKey.load());
        renderFormButtons(panel);

        const questionCount = Object.keys(STATE.form.radio_question_map).length + Object.keys(STATE.form.checkbox_question_map || {}).length + Object.keys(STATE.form.input_question_map).length;
        setStatus(panel, questionCount > 0 ? `Loaded ${questionCount} question${questionCount === 1 ? '' : 's'}.` : 'No supported questions found.');
    }

    function renderFormButtons(panel) {
        const wrapper = panel.querySelector('.agf-form-buttons');
        wrapper.replaceChildren();

        const formButtons = getFormButtons();
        if (formButtons.length === 0) {
            return;
        }

        const title = document.createElement('div');
        title.className = 'agf-section-title';
        title.textContent = 'Form buttons';
        wrapper.appendChild(title);

        for (const formButton of formButtons) {
            const fillButton = createButton(`Fill & ${formButton.text}`, 'fill-click');
            fillButton.dataset.buttonText = formButton.text;
            wrapper.appendChild(fillButton);
        }
    }

    function renderQuestions(panel, formMap, answerKey) {
        const form = panel.querySelector('.agf-form');
        form.replaceChildren();

        for (const [question, options] of Object.entries(formMap.radio_question_map)) {
            form.appendChild(renderRadioQuestion(question, options, answerKey.get(question)));
        }

        for (const [question, options] of Object.entries(formMap.checkbox_question_map || {})) {
            form.appendChild(renderCheckboxQuestion(question, options, answerKey.get(question)));
        }

        for (const question of Object.keys(formMap.input_question_map)) {
            form.appendChild(renderInputQuestion(question, answerKey.get(question)));
        }

        if (!form.hasChildNodes()) {
            const empty = document.createElement('p');
            empty.className = 'agf-empty';
            empty.textContent = 'No radio or text input questions found on this page.';
            form.appendChild(empty);
        }
    }

    function renderRadioQuestion(question, options, savedValue) {
        const fieldset = document.createElement('fieldset');
        fieldset.className = 'agf-question';

        const legend = document.createElement('legend');
        legend.textContent = question;
        fieldset.appendChild(legend);

        for (const option of options) {
            const label = document.createElement('label');
            const input = document.createElement('input');
            input.type = 'radio';
            input.name = `agf-${hashText(question)}`;
            input.value = option;
            input.dataset.questionKey = question;
            input.dataset.questionType = 'radio';
            input.checked = option === savedValue;

            label.appendChild(input);
            label.append(` ${option}`);
            fieldset.appendChild(label);
        }

        return fieldset;
    }

    function renderCheckboxQuestion(question, options, savedValue) {
        const selectedValues = Array.isArray(savedValue) ? savedValue : [];
        const fieldset = document.createElement('fieldset');
        fieldset.className = 'agf-question';

        const legend = document.createElement('legend');
        legend.textContent = question;
        fieldset.appendChild(legend);

        for (const option of options) {
            const label = document.createElement('label');
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.value = option;
            input.dataset.questionKey = question;
            input.dataset.questionType = 'checkbox';
            input.checked = selectedValues.includes(option);

            label.appendChild(input);
            label.append(` ${option}`);
            fieldset.appendChild(label);
        }

        return fieldset;
    }

    function renderInputQuestion(question, savedValue) {
        const wrapper = document.createElement('label');
        wrapper.className = 'agf-question';
        const mathAnswer = calculateMathAnswer(question);

        const title = document.createElement('span');
        title.textContent = question;

        const input = document.createElement('input');
        input.type = 'text';
        input.value = savedValue || mathAnswer || '';
        input.placeholder = 'Enter answer';
        input.dataset.questionKey = question;
        input.dataset.questionType = 'input';

        wrapper.appendChild(title);
        wrapper.appendChild(input);
        return wrapper;
    }

    function saveAnswersFromPanel(panel) {
        const answerKey = AnswerKey.load();
        const fields = panel.querySelectorAll('[data-question-key]');
        const checkboxValues = {};

        for (const field of fields) {
            const question = field.dataset.questionKey;
            const type = field.dataset.questionType;
            if (field.type === 'radio' && !field.checked) {
                continue;
            }
            if (field.type === 'checkbox') {
                if (!checkboxValues[question]) {
                    checkboxValues[question] = [];
                }
                if (field.checked) {
                    checkboxValues[question].push(field.value);
                }
                continue;
            }
            answerKey.set(question, field.value, type);
        }

        for (const [question, values] of Object.entries(checkboxValues)) {
            answerKey.set(question, values, 'checkbox');
        }

        answerKey.save();
    }

    function fillFormFromAnswerKey(answerKey) {
        let filledCount = 0;

        for (const question of getQuestionContainers()) {
            const questionText = getQuestionText(question);
            const mathAnswer = calculateMathAnswer(questionText);
            if (mathAnswer !== null && fillTextInput(question, mathAnswer)) {
                filledCount += 1;
                continue;
            }

            const answer = answerKey.get(questionText);
            if (!answer || (Array.isArray(answer) && answer.length === 0)) {
                continue;
            }

            if (clickRadioOption(question, answer) || clickCheckboxOptions(question, answer) || fillTextInput(question, answer)) {
                filledCount += 1;
            }
        }

        return filledCount;
    }

    function getQuestionContainers() {
        const containers = Array.from(document.querySelectorAll('[role="listitem"]'));
        const containers_checkbox = Array.from(document.querySelectorAll('div[data-user-email-address]'));
        const all_containers = [...containers, ...containers_checkbox];
        if (all_containers.length > 0) {
            return all_containers;
        }

        return Array.from(document.querySelectorAll('div[data-params]'));
    }

    function getQuestionText(container) {
        if (!container) {
            return '';
        }

        const heading = container.querySelector('[role="heading"], [aria-level="2"], [aria-level="3"]');
        if (heading && normalizeText(heading.textContent).length > 0) {
            var clear_question_text = cleanQuestionText(heading.textContent);
            if (clear_question_text.length > 0) {
                return clear_question_text;
            }
        }

        const labelledElement = container.querySelector('[aria-labelledby]');
        if (labelledElement) {
            const ids = labelledElement.getAttribute('aria-labelledby').split(/\s+/);
            const label = ids.map(id => document.getElementById(id)).filter(Boolean).map(element => element.textContent).join(' ');
            var clear_question_text = cleanQuestionText(label);
            if (clear_question_text.length > 0) {
                return clear_question_text;
            }
        }
        var clear_question_text = normalizeText(cleanQuestionText(container.innerText || ''));

        return clear_question_text;
    }

    function getRadioOptions(container) {
        const options = Array.from(container.querySelectorAll('[role="radio"]'));
        return options.map(option => {
            return {
                element: option,
                text: cleanOptionText(option.getAttribute('aria-label') || option.innerText || option.dataset.value || ''),
            };
        }).filter(option => option.text);
    }

    function getCheckboxOptions(container) {
        const options = Array.from(container.querySelectorAll('[role="checkbox"]'));
        return options.map(option => {
            return {
                element: option,
                text: cleanOptionText(option.getAttribute('aria-label') || option.innerText || option.dataset.value || ''),
            };
        }).filter(option => option.text);
    }

    function getFormButtons() {
        const panel = document.getElementById(PANEL_ID);
        const buttons = Array.from(document.querySelectorAll('div[role="button"]'));
        const seenTexts = new Set();

        return buttons.map((button, index) => {
            return {
                element: button,
                text: cleanOptionText(button.innerText || button.getAttribute('aria-label') || ''),
                index,
            };
        }).filter(button => {
            if (!button.text || seenTexts.has(button.text)) {
                return false;
            }
            if (panel && panel.contains(button.element)) {
                return false;
            }
            if (button.element.getAttribute('aria-disabled') === 'true') {
                return false;
            }
            seenTexts.add(button.text);
            return button.element.offsetParent !== null;
        }).sort((left, right) => {
            const leftIsNext = isNextButtonText(left.text);
            const rightIsNext = isNextButtonText(right.text);
            if (leftIsNext !== rightIsNext) {
                return leftIsNext ? -1 : 1;
            }
            return left.index - right.index;
        });
    }

    function isNextButtonText(text) {
        const normalizedText = normalizeText(text);
        return normalizedText === 'tiếp' || normalizedText === 'next';
    }

    function getTextInput(container) {
        const fields = Array.from(container.querySelectorAll([
            'input[type="text"]',
            'input[type="email"]',
            'input[type="number"]',
            'input[type="url"]',
            'textarea',
            '[role="textbox"][contenteditable="true"]',
        ]));
        return fields.length > 0;
    }

    function clickRadioOption(container, answer) {
        if (Array.isArray(answer)) {
            return false;
        }

        const matchingOption = getRadioOptions(container).find(option => normalizeText(option.text) === normalizeText(answer));
        if (!matchingOption) {
            return false;
        }

        matchingOption.element.click();
        return true;
    }

    function clickCheckboxOptions(container, answer) {
        if (!Array.isArray(answer)) {
            return false;
        }

        const selectedAnswers = answer.map(value => normalizeText(value));
        const options = getCheckboxOptions(container);
        let changedCount = 0;

        for (const option of options) {
            const shouldBeChecked = selectedAnswers.includes(normalizeText(option.text));
            const isChecked = option.element.getAttribute('aria-checked') === 'true';
            if (shouldBeChecked !== isChecked) {
                option.element.click();
                changedCount += 1;
            }
        }

        return changedCount > 0 || selectedAnswers.length > 0;
    }

    function fillTextInput(container, answer) {
        if (Array.isArray(answer)) {
            return false;
        }

        if (!getTextInput(container)) {
            return false;
        }

        const field = container.querySelector([
            'input[type="text"]',
            'input[type="email"]',
            'input[type="number"]',
            'input[type="url"]',
            'textarea',
            '[role="textbox"][contenteditable="true"]',
        ]);
        if (!field) {
            return false;
        }

        if (typeof field.focus === 'function') {
            field.focus();
        }
        setFieldValue(field, answer);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
        if (typeof field.blur === 'function') {
            field.blur();
        }
        return true;
    }

    function setFieldValue(field, value) {
        if (field.isContentEditable) {
            field.textContent = value;
            return;
        }

        if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
            const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const valueSetter = Object.getOwnPropertyDescriptor(prototype, 'value').set;
            valueSetter.call(field, value);
        }
    }

    function setStatus(panel, message) {
        panel.querySelector('.agf-status').textContent = message;
    }

    function normalizeText(text) {
        return String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
    }

    function cleanQuestionText(text) {
        return String(text || '').replace(/\s+\*$/, '').replace(/\s+/g, ' ').trim();
    }

    function cleanOptionText(text) {
        return String(text || '').replace(/\s+/g, ' ').trim();
    }

    function calculateMathAnswer(text) {
        const normalizedText = String(text || '').replace(/\s+/g, '').toLowerCase();
        const match = normalizedText.match(/(\d+(?:[.,]\d+)?)([+\-*/x×÷:／])(\d+(?:[.,]\d+)?)=/);
        if (!match) {
            return null;
        }

        const left = Number(match[1].replace(',', '.'));
        const operator = match[2];
        const right = Number(match[3].replace(',', '.'));
        if (!Number.isFinite(left) || !Number.isFinite(right)) {
            return null;
        }

        let result = null;
        if (operator === '+') {
            result = left + right;
        } else if (operator === '-') {
            result = left - right;
        } else if (operator === '*' || operator === 'x' || operator === '×') {
            result = left * right;
        } else if (operator === '/' || operator === '÷' || operator === ':' || operator === '／') {
            if (right === 0) {
                return null;
            }
            result = left / right;
        }

        return Number.isInteger(result) ? String(result) : String(Number(result.toFixed(10)));
    }

    function hashText(text) {
        let hash = 0;
        for (let index = 0; index < text.length; index += 1) {
            hash = ((hash << 5) - hash) + text.charCodeAt(index);
            hash |= 0;
        }
        return Math.abs(hash);
    }

    function injectStyles() {
        const style = document.createElement('style');
        style.textContent = `
            #${PANEL_ID} {
                position: fixed;
                right: 16px;
                top: 16px;
                z-index: 2147483647;
                width: 360px;
                max-height: 70vh;
                overflow: hidden;
                border-radius: 12px;
                box-shadow: 0 8px 30px rgba(0, 0, 0, 0.25);
                background: #fff;
                color: #202124;
                font: 13px/1.4 Arial, sans-serif;
            }

            #${PANEL_ID} .agf-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 10px 12px;
                background: #673ab7;
                color: #fff;
            }

            #${PANEL_ID} .agf-body {
                max-height: calc(70vh - 40px);
                overflow: auto;
                padding: 12px;
            }

            #${PANEL_ID}.agf-collapsed .agf-body {
                display: none;
            }

            #${PANEL_ID} button {
                cursor: pointer;
                border: 0;
                border-radius: 6px;
                padding: 6px 9px;
                background: #f1f3f4;
                color: #202124;
            }

            #${PANEL_ID} button:hover {
                background: #e8eaed;
            }

            #${PANEL_ID} .agf-icon-button {
                width: 28px;
                height: 28px;
                padding: 0;
                background: rgba(255, 255, 255, 0.2);
                color: #fff;
                font-size: 18px;
            }

            #${PANEL_ID} .agf-actions {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                margin-bottom: 8px;
            }

            #${PANEL_ID} .agf-status {
                margin-bottom: 10px;
                color: #5f6368;
            }

            #${PANEL_ID} .agf-form-buttons {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                margin-bottom: 10px;
            }

            #${PANEL_ID} .agf-section-title {
                flex: 0 0 100%;
                color: #5f6368;
                font-weight: 700;
            }

            #${PANEL_ID} .agf-question {
                display: flex;
                flex-direction: column;
                gap: 6px;
                margin: 0 0 10px;
                border: 1px solid #dadce0;
                border-radius: 8px;
                padding: 10px;
            }

            #${PANEL_ID} legend,
            #${PANEL_ID} .agf-question > span {
                margin-bottom: 2px;
                font-weight: 700;
            }

            #${PANEL_ID} input[type="text"] {
                width: 100%;
                box-sizing: border-box;
                border: 1px solid #dadce0;
                border-radius: 6px;
                padding: 7px;
            }

            #${PANEL_ID} label {
                cursor: pointer;
            }

            #${PANEL_ID} .agf-empty {
                margin: 8px 0 0;
                color: #5f6368;
            }
        `;
        document.head.appendChild(style);
    }

    window.AutoGoogleForm = {
        getForm,
        getButtonByText,
        getElementByXPath,
        getElementsByXPath,
        getParentOfItem,
        getParentKey,
        calculateMathAnswer,
        fill: () => fillFormFromAnswerKey(AnswerKey.load()),
    };
})();
