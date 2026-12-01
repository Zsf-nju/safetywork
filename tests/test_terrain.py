"""Exercise the task terrain with a real project in an isolated browser profile."""
from datetime import date, timedelta
from io import BytesIO

from PIL import Image
from playwright.sync_api import expect, sync_playwright

from test_workspace import BASE, OUT


def run():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True)
        # Reduced motion fixes the exposure. Only workload changes can alter the map.
        page = browser.new_page(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        figure = page.locator('[data-terrain]')
        modal = page.locator('#modal')

        def action(name):
            page.locator(f'[data-action="{name}"]').first.click()

        def submit():
            modal.locator('[type=submit]').click()
            expect(modal).not_to_be_visible()

        def workload(total, done):
            expect(figure).to_have_attribute('data-total', str(total))
            expect(figure).to_have_attribute('data-done', str(done))
            expect(figure.locator('.terrain-total b')).to_have_text(str(total))
            page.wait_for_function('''() => {
                const canvas = document.querySelector('[data-terrain] canvas');
                return canvas && canvas.width === canvas.clientWidth &&
                    canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
                        .data.some((value,i) => i%4 === 3 && value);
            }''')

        def geometry():
            return figure.locator('canvas').evaluate('canvas => canvas.toDataURL()')

        def opaque_area():
            return figure.locator('canvas').evaluate('''canvas => {
                const pixels = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
                let count = 0;
                for (let i = 3; i < pixels.length; i+=4) if (pixels[i] >= 250) count++;
                return count;
            }''')

        page.goto(BASE + '/#studio')
        workload(0, 0)
        assert opaque_area() < 100, 'An empty plot must show no landmass'
        page.locator('[data-lang="zh-CN"]').click()
        action('new-project')
        modal.locator('[name=title]').fill('地形对照')
        modal.locator('[name=goal]').fill('比较不同任务量的地形')
        modal.locator('[name=due]').fill((date.today() + timedelta(days=14)).isoformat())
        for checkbox in modal.locator('[name=types]:not([value=bench])').all():
            checkbox.uncheck()
        submit()
        expect(page.locator('#stage-status')).to_be_visible()
        project_url = page.url

        images, shapes, areas = [], [], []
        previous = 1
        for target in [1, 6, 18]:
            page.goto(project_url)
            for i in range(previous, target):
                action('add-check')
                modal.locator('[name=text]').fill(f'安排 {i}')
                submit()
            page.goto(BASE + '/#studio')
            workload(target, 0)
            expect(figure.locator('.terrain-key')).to_contain_text(f'1 个阶段 + {target-1} 个清单项')
            shapes.append(geometry())
            areas.append(opaque_area())
            images.append(Image.open(BytesIO(figure.screenshot())).convert('RGB'))
            previous = target

        assert len(set(shapes)) == 3 and areas[1] > areas[0] * 1.4, (areas, 'Task geometry must grow')
        gap = 8
        montage = Image.new('RGB', (sum(im.width for im in images) + 2*gap, max(im.height for im in images)), '#f6f4e9')
        left = 0
        for im in images:
            montage.paste(im, (left, 0))
            left += im.width + gap
        montage.save(OUT / 'terrain-1-6-18.png', optimize=True)

        page.goto(project_url)
        page.locator('[data-check]').first.check()
        expect(page.locator('.check-row.done')).to_have_count(1)
        page.locator('#stage-status').select_option('done')
        expect(page.locator('.stage-status-label')).to_have_attribute('data-state', 'done')
        page.goto(BASE + '/#studio')
        workload(18, 2)
        completed = geometry()
        assert completed != shapes[-1], 'Finished work must change the contour color'
        page.reload()
        workload(18, 2)
        assert geometry() == completed, 'Reload must reproduce the same terrain'
        page.goto(BASE + '/#home')
        workload(18, 2)

        page.goto(project_url)
        action('delete-check')
        submit()
        page.goto(BASE + '/#studio')
        workload(17, 1)
        page.goto(project_url)
        action('archive')
        expect(page.locator('[data-action=archive]')).to_contain_text('取消归档')
        page.goto(BASE + '/#studio')
        workload(0, 0)
        page.goto(BASE + '/#home')
        workload(0, 0)

        # Exercise the large-workload boundary without submitting 289 dialogs.
        page.goto(BASE + '/#studio')
        large_shapes, large_areas = [], []
        for total in [288, 289]:
            page.evaluate('''async total => {
                const {openDB,read,write} = await import('./db.js');
                const db = await openDB();
                const state = await read(db,'workspace','state');
                const project = state.projects[0];
                project.archived = false;
                const stage = project.stages[0];
                stage.status = 'planned';
                stage.checks = Array.from({length:total-1},(_,i) => ({id:String(i),text:'Task '+i,done:false}));
                await write(db,state);
                db.close();
            }''', total)
            page.reload()
            workload(total, 0)
            large_shapes.append(geometry())
            large_areas.append(opaque_area())
        assert large_shapes[0] != large_shapes[1] and large_areas[1] >= large_areas[0], large_areas
        expect(figure.locator('.terrain-key')).to_contain_text('24 座满峰')
        assert not errors, errors
        browser.close()
        print(f'Terrain passed. Opaque areas at 1/6/18 and 288/289 tasks: {areas}, {large_areas}')


if __name__ == '__main__':
    run()
