"""Verify the path from a project to a paper note, and between views of a busy month."""
from playwright.sync_api import expect, sync_playwright
from test_workspace import BASE, OUT


def check():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True)
        page = browser.new_page(viewport={'width': 1440, 'height': 900})
        failures = []
        page.on('pageerror', lambda err: failures.append(str(err)))
        page.on('response', lambda response: failures.append(str(response.status)+' '+response.url)
                if response.status >= 400 and response.url.startswith(BASE) else None)
        page.goto(BASE+'/#studio')
        page.locator('[data-action="new-project"]').first.click()
        form = page.locator('#dialog-form')
        for name, value in [('title', 'Notes on uncertainty'), ('goal', 'Study calibration'),
                            ('start', '2027-04-01'), ('due', '2027-04-30')]:
            form.locator('[name='+name+']').fill(value)
        form.locator('[type=submit]').click()
        page.locator('[data-action="new-paper"]').click()
        form.locator('[name=title]').fill('Estimating uncertainty')
        form.locator('[name=pdf]').set_input_files({'name':'sample.pdf','mimeType':'application/pdf',
                                                   'buffer':b'%PDF-1.4\ntrailer<</Size 0>>\n%%EOF'})
        form.locator('[name=findings]').fill('Unexpected cohort boundary')
        form.locator('[type=submit]').click()
        expect(page.locator('#modal')).not_to_be_visible()
        page.keyboard.press('Control+k')
        search = page.locator('#workspace-search')
        search.get_by_role('combobox').fill('cohort boundary')
        expect(search.get_by_role('option')).to_have_count(1)
        search.get_by_role('combobox').press('Enter')
        expect(page.locator('.library-inspector')).to_contain_text('Unexpected cohort boundary')
        page.locator('.bar nav [href="#calendar"]').click()
        page.locator('[data-action="month-jump"]').click()
        form.locator('[name=month]').fill('2027-04')
        form.locator('[type=submit]').click()
        entries = page.locator('.calendar-agenda .schedule-entry')
        expect(entries).to_have_count(7)
        expect(page.locator('.month-profile i')).to_have_count(30)
        expect(page.locator('.month-profile [data-mark="on"]')).to_have_count(6)
        assert all(value.startswith('2027-04-') for value in entries.locator('time')
                   .evaluate_all('(elements) => elements.map(node=>node.dateTime)'))
        page.locator('.day-number[data-id="2027-04-30"]').press('ArrowRight')
        expect(page.locator('.month-jump')).to_have_text('May 2027')
        expect(page.locator('.day-number[data-id="2027-05-01"]')).to_be_focused()
        expect(entries).to_have_count(0)
        page.locator('.agenda-empty [data-action="scheduled-month"]').click()
        expect(page.locator('.month-jump')).to_have_text('April 2027')
        page.set_viewport_size({'width':375,'height':667})
        page.locator('[data-action="calendar-view"][data-id="list"]').click()
        expect(entries.first).to_be_visible()
        expect(page.locator('.calendar-grid')).not_to_be_visible()
        page.locator('[data-lang="zh-CN"]').click()
        expect(page.locator('.calendar-agenda')).to_contain_text('本月日程')
        entries.first.click()
        page.locator('#stage-picker').select_option(label='算法设计')
        expect(page.locator('.tool-header h2')).to_have_text('算法设计')
        stage_url = page.url
        page.locator('.bar nav [href="#home"]').click()
        page.reload()
        page.locator('.cover-link').click()
        expect(page).to_have_url(stage_url)
        for route in ['studio','calendar','library','home']:
            page.goto(BASE+'/#'+route)
            for width in [320,390,768,1280]:
                page.set_viewport_size({'width':width,'height':800})
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(route,width)
        assert not failures, failures
        browser.close()
        print('PASS: note search to exact paper, month jump and agenda, keyboard month boundary, mobile list and stage picker, resume after reload, responsive pages.')


if __name__=='__main__':
    check()
