<?php

namespace Tests\Feature\Sheets;

use App\Enums\DriveItemType;
use App\Enums\DriveRole;
use App\Models\DriveItem;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use PhpOffice\PhpSpreadsheet\Cell\DataValidation;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\Border;
use PhpOffice\PhpSpreadsheet\Style\Conditional;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Style\Font;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Tests\TestCase;

class ExcelTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(config('drive.disk'));
        $this->owner = User::factory()->create();
        $this->actingAs($this->owner);
    }

    /** Upload a workbook built by `$build` to Drive as "Budget.xlsx". */
    private function uploadWorkbook(callable $build, array $attributes = []): DriveItem
    {
        $book = new Spreadsheet;
        $build($book);
        $path = tempnam(sys_get_temp_dir(), 'test');
        (new Xlsx($book))->save($path);

        $item = DriveItem::factory()->for($this->owner, 'owner')->create([
            'name' => 'Budget.xlsx',
            'mime_type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'size' => filesize($path),
            ...$attributes,
        ]);
        Storage::disk($item->disk)->put($item->path, file_get_contents($path));
        unlink($path);

        return $item;
    }

    public function test_an_uploaded_workbook_opens_as_a_spreadsheet_with_its_values_formulas_and_formatting(): void
    {
        $folder = DriveItem::factory()->folder()->for($this->owner, 'owner')->create();
        $file = $this->uploadWorkbook(function (Spreadsheet $book) {
            $sheet = $book->getActiveSheet()->setTitle('Costs');
            $sheet->fromArray([['Item', 'Amount'], ['Rent', 1200], ['Food', 310.5]]);
            $sheet->setCellValue('B4', '=_xlfn.SUM(B2:B3)');
            $sheet->getStyle('A1:B1')->getFont()->setBold(true);
            $sheet->getStyle('B2:B4')->getNumberFormat()->setFormatCode('"€"#,##0.00');
            $sheet->getStyle('A4')->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB('FFF2CC');
            $sheet->setCellValue('A5', 45658); // 2025-01-01
            $sheet->getStyle('A5')->getNumberFormat()->setFormatCode('yyyy-mm-dd');
            $sheet->getColumnDimension('A')->setWidth(30);
            $sheet->freezePane('A2');
            $notes = $book->createSheet()->setTitle('Notes')->setCellValue('A1', 'Hello');
            $notes->getTabColor()->setRGB('FF0000');
            $notes->setSheetState(Worksheet::SHEETSTATE_HIDDEN);
        }, ['parent_id' => $folder->id]);

        $response = $this->post("/sheets/import/{$file->id}");

        $spreadsheet = DriveItem::where('type', DriveItemType::Spreadsheet)->sole();
        $response->assertRedirect("/sheets/{$spreadsheet->id}");
        $this->assertSame('Budget', $spreadsheet->name);
        $this->assertSame($folder->id, $spreadsheet->parent_id);

        [$costs, $notes] = $spreadsheet->document->content['sheets'];
        $this->assertSame(['Costs', 'Notes'], [$costs['name'], $notes['name']]);
        $this->assertSame(['v' => 'Item', 'st' => ['b' => true]], $costs['cells']['0:0']);
        $this->assertSame(['v' => '310.5', 'st' => ['fmt' => 'currency', 'cur' => 'EUR', 'dp' => 2]], $costs['cells']['2:1']);
        $this->assertSame('=SUM(B2:B3)', $costs['cells']['3:1']['v']);
        $this->assertSame('#fff2cc', $costs['cells']['3:0']['st']['bg']);
        $this->assertSame('2025-01-01', $costs['cells']['4:0']['v']);
        $this->assertSame(1, $costs['frozenRows']);
        $this->assertGreaterThan(200, $costs['cols']['0']);
        $this->assertSame('Hello', $notes['cells']['0:0']['v']);
        $this->assertSame('#ff0000', $notes['color']);
        $this->assertTrue($notes['hidden']);

        // The file itself is untouched and opens the same spreadsheet next time.
        Storage::disk($file->disk)->assertExists($file->path);
        $this->post("/sheets/import/{$file->id}")->assertRedirect("/sheets/{$spreadsheet->id}");
        $this->assertSame(1, DriveItem::where('type', DriveItemType::Spreadsheet)->count());
    }

    public function test_cells_beyond_the_grid_are_dropped_with_a_notice(): void
    {
        $file = $this->uploadWorkbook(fn (Spreadsheet $book) => $book->getActiveSheet()
            ->setCellValue('A1', 'kept')
            ->setCellValue('BA1', 'column 53')
            ->setCellValue('A5001', 'row 5001'));

        $this->post("/sheets/import/{$file->id}")->assertSessionHas('notice');

        $cells = DriveItem::where('type', DriveItemType::Spreadsheet)->sole()->document->content['sheets'][0]['cells'];
        $this->assertSame(['0:0'], array_keys($cells));
    }

    public function test_a_viewer_gets_their_own_copy_in_their_drive(): void
    {
        $file = $this->uploadWorkbook(fn (Spreadsheet $book) => $book->getActiveSheet()->setCellValue('A1', 'x'));
        $viewer = User::factory()->create();
        $file->shares()->create(['user_id' => $viewer->id, 'role' => DriveRole::Viewer]);

        $this->actingAs($viewer)->post("/sheets/import/{$file->id}")->assertRedirect();

        $copy = DriveItem::where('type', DriveItemType::Spreadsheet)->sole();
        $this->assertSame($viewer->id, $copy->user_id);
        $this->assertNull($copy->parent_id);
    }

    public function test_only_people_with_access_can_open_a_file_and_only_spreadsheet_files_convert(): void
    {
        $file = $this->uploadWorkbook(fn () => null);
        $this->actingAs(User::factory()->create())->post("/sheets/import/{$file->id}")->assertForbidden();

        $text = DriveItem::factory()->for($this->owner, 'owner')->create(['name' => 'notes.txt']);
        $this->actingAs($this->owner)->post("/sheets/import/{$text->id}")->assertNotFound();
    }

    public function test_a_file_that_is_not_really_a_spreadsheet_comes_back_with_a_notice(): void
    {
        $file = DriveItem::factory()->for($this->owner, 'owner')->create(['name' => 'broken.xlsx']);
        Storage::disk($file->disk)->put($file->path, 'not a zip');

        $this->post("/sheets/import/{$file->id}")->assertSessionHas('notice', '“broken.xlsx” could not be read as a spreadsheet.');
        $this->assertSame(0, DriveItem::where('type', DriveItemType::Spreadsheet)->count());
    }

    public function test_a_spreadsheet_downloads_as_xlsx_with_formulas_and_formatting(): void
    {
        $this->post('/sheets', ['name' => 'Report'])->assertRedirect();
        $spreadsheet = DriveItem::where('type', DriveItemType::Spreadsheet)->sole();
        $spreadsheet->document->update(['content' => ['type' => 'spreadsheet', 'sheets' => [[
            'id' => 's1',
            'name' => 'Q1',
            'cells' => [
                '0:0' => ['v' => 'Total', 'st' => ['b' => true]],
                '0:1' => ['v' => '=SUM(B2:B3)', 'st' => ['fmt' => 'percent', 'dp' => 1]],
                '1:1' => ['v' => '0.25'],
                '2:1' => ['v' => '007', 'st' => ['fmt' => 'text']],
                '3:0' => ['v' => '2025-03-31'],
            ],
            'cols' => ['0' => 180],
            'frozenRows' => 1,
        ]]]]);

        $response = $this->get("/sheets/{$spreadsheet->id}/export")->assertOk()->assertDownload('Report.xlsx');

        $book = IOFactory::load($response->getFile()->getPathname());
        $sheet = $book->getSheetByNameOrThrow('Q1');
        $this->assertSame('=SUM(B2:B3)', $sheet->getCell('B1')->getValue());
        $this->assertSame('0.0%', $sheet->getStyle('B1')->getNumberFormat()->getFormatCode());
        $this->assertTrue($sheet->getStyle('A1')->getFont()->getBold());
        $this->assertSame(0.25, $sheet->getCell('B2')->getValue());
        $this->assertSame('007', $sheet->getCell('B3')->getValue());
        $this->assertSame('2025-03-31', $sheet->getCell('A4')->getFormattedValue());
        $this->assertSame('A2', $sheet->getFreezePane());
    }

    public function test_fonts_borders_wrapping_row_heights_and_custom_formats_survive_a_round_trip(): void
    {
        $file = $this->uploadWorkbook(function (Spreadsheet $book) {
            $sheet = $book->getActiveSheet();
            $sheet->setCellValue('A1', 'Heading')->setCellValue('B1', 0.5)->setCellValue('A2', 'A long note that wraps')->setCellValue('B2', 1234.5);
            $sheet->getStyle('A1')->getFont()->setName('Georgia')->setSize(18)->setUnderline(Font::UNDERLINE_SINGLE);
            $sheet->getStyle('A1')->getBorders()->getBottom()->setBorderStyle(Border::BORDER_MEDIUM)->getColor()->setRGB('FF0000');
            $sheet->getStyle('A2')->getAlignment()->setWrapText(true)->setVertical(Alignment::VERTICAL_TOP);
            $sheet->getStyle('B1')->getNumberFormat()->setFormatCode('h:mm');
            $sheet->getStyle('B2')->getNumberFormat()->setFormatCode('#,##0.0;[Red]-#,##0.0');
            $sheet->getRowDimension(2)->setRowHeight(45);
            $sheet->mergeCells('C1:D2');
            $sheet->getStyle('B1')->getAlignment()->setTextRotation(45);
        });

        $this->post("/sheets/import/{$file->id}")->assertRedirect();
        $spreadsheet = DriveItem::where('type', DriveItemType::Spreadsheet)->sole();
        $sheet = $spreadsheet->document->content['sheets'][0];

        $this->assertSame(['u' => true, 'font' => 'Georgia', 'size' => 18, 'bd' => ['b' => ['s' => 'medium', 'c' => '#ff0000']]], $sheet['cells']['0:0']['st']);
        $this->assertSame(['valign' => 'top', 'wrap' => 'wrap'], $sheet['cells']['1:0']['st']);
        $this->assertSame(['rot' => 45, 'fmt' => 'custom', 'pat' => 'h:mm'], $sheet['cells']['0:1']['st']);
        $this->assertSame(['C1:D2'], $sheet['merges']);
        $this->assertSame(['fmt' => 'custom', 'pat' => '#,##0.0;[Red]-#,##0.0'], $sheet['cells']['1:1']['st']);
        $this->assertSame(60, $sheet['rows']['1']);

        $exported = IOFactory::load($this->get("/sheets/{$spreadsheet->id}/export")->getFile()->getPathname())->getActiveSheet();
        $this->assertSame('Georgia', $exported->getStyle('A1')->getFont()->getName());
        $this->assertEquals(18, $exported->getStyle('A1')->getFont()->getSize());
        $this->assertSame(Border::BORDER_MEDIUM, $exported->getStyle('A1')->getBorders()->getBottom()->getBorderStyle());
        $this->assertTrue($exported->getStyle('A2')->getAlignment()->getWrapText());
        $this->assertSame('#,##0.0;[Red]-#,##0.0', $exported->getStyle('B2')->getNumberFormat()->getFormatCode());
        $this->assertEquals(45, $exported->getRowDimension(2)->getRowHeight());
        $this->assertSame(['C1:D2'], array_keys($exported->getMergeCells()));
        $this->assertSame(45, $exported->getStyle('B1')->getAlignment()->getTextRotation());
    }

    public function test_data_validation_survives_a_round_trip(): void
    {
        $file = $this->uploadWorkbook(function (Spreadsheet $book) {
            $sheet = $book->getActiveSheet();
            $list = (new DataValidation)->setType(DataValidation::TYPE_LIST)->setFormula1('"Open,Done"')
                ->setShowErrorMessage(true)->setErrorStyle(DataValidation::STYLE_STOP)
                ->setShowInputMessage(true)->setPrompt('Pick a status');
            $sheet->setDataValidation('A2:A50', $list);
            $sheet->setDataValidation('B2:B50', (new DataValidation)->setType(DataValidation::TYPE_WHOLE)
                ->setOperator(DataValidation::OPERATOR_BETWEEN)->setFormula1('1')->setFormula2('10'));
            $sheet->setDataValidation('C2', (new DataValidation)->setType(DataValidation::TYPE_LIST)->setFormula1('$E$1:$E$3'));
            $sheet->setDataValidation('D2:D9', (new DataValidation)->setType(DataValidation::TYPE_DATE)
                ->setOperator(DataValidation::OPERATOR_GREATERTHAN)->setFormula1('45658'));
        });

        $this->post("/sheets/import/{$file->id}")->assertRedirect();
        $spreadsheet = DriveItem::where('type', DriveItemType::Spreadsheet)->sole();
        $rules = collect($spreadsheet->document->content['sheets'][0]['dv'])->keyBy('range');

        $this->assertSame(['type' => 'list', 'values' => ['Open', 'Done'], 'strict' => true, 'help' => 'Pick a status'], collect($rules['A2:A50'])->except('id', 'range')->all());
        $this->assertSame(['type' => 'number', 'condition' => 'between', 'values' => ['1', '10'], 'strict' => false], collect($rules['B2:B50'])->except('id', 'range')->all());
        $this->assertSame(['E1:E3'], $rules['C2:C2']['values']);
        $this->assertSame(['type' => 'date', 'condition' => 'after', 'values' => ['2025-01-01']], collect($rules['D2:D9'])->only('type', 'condition', 'values')->all());

        $exported = IOFactory::load($this->get("/sheets/{$spreadsheet->id}/export")->getFile()->getPathname())->getActiveSheet();
        $validations = $exported->getDataValidationCollection();
        $this->assertSame('"Open,Done"', $validations['A2:A50']->getFormula1());
        $this->assertSame(DataValidation::STYLE_STOP, $validations['A2:A50']->getErrorStyle());
        $this->assertSame('Pick a status', $validations['A2:A50']->getPrompt());
        $this->assertSame(DataValidation::OPERATOR_GREATERTHAN, $validations['D2:D9']->getOperator());
        $this->assertSame('45658', $validations['D2:D9']->getFormula1());
    }

    public function test_conditional_formatting_survives_a_round_trip(): void
    {
        $file = $this->uploadWorkbook(function (Spreadsheet $book) {
            $over = (new Conditional)->setConditionType(Conditional::CONDITION_CELLIS)->setOperatorType(Conditional::OPERATOR_GREATERTHAN)->setConditions(['100']);
            $over->getStyle()->getFont()->setBold(true)->getColor()->setRGB('CC0000');
            $late = (new Conditional)->setConditionType(Conditional::CONDITION_CONTAINSTEXT)->setOperatorType(Conditional::OPERATOR_CONTAINSTEXT)->setText('late');
            $late->getStyle()->getFill()->setFillType(Fill::FILL_SOLID)->getEndColor()->setRGB('FFF2CC');
            $book->getActiveSheet()->setConditionalStyles('B2:B20', [$over])->setConditionalStyles('C2:C20', [$late]);
        });

        $this->post("/sheets/import/{$file->id}")->assertRedirect();
        $spreadsheet = DriveItem::where('type', DriveItemType::Spreadsheet)->sole();
        $rules = collect($spreadsheet->document->content['sheets'][0]['cf'])->keyBy('range');

        $this->assertSame(['condition' => 'gt', 'values' => ['100'], 'style' => ['b' => true, 'color' => '#cc0000']], collect($rules['B2:B20'])->only('condition', 'values', 'style')->all());
        $this->assertSame(['condition' => 'textContains', 'values' => ['late'], 'style' => ['bg' => '#fff2cc']], collect($rules['C2:C20'])->only('condition', 'values', 'style')->all());

        $exported = IOFactory::load($this->get("/sheets/{$spreadsheet->id}/export")->getFile()->getPathname())->getActiveSheet();
        $styles = $exported->getConditionalStylesCollection();
        $this->assertSame(Conditional::OPERATOR_GREATERTHAN, $styles['B2:B20'][0]->getOperatorType());
        $this->assertSame('late', $styles['C2:C20'][0]->getText());
    }

    public function test_a_spreadsheet_also_downloads_as_ods(): void
    {
        $this->post('/sheets', ['name' => 'Plan'])->assertRedirect();
        $spreadsheet = DriveItem::where('type', DriveItemType::Spreadsheet)->sole();
        $spreadsheet->document->update(['content' => ['type' => 'spreadsheet', 'sheets' => [[
            'id' => 's1', 'name' => 'Q1', 'cells' => ['0:0' => ['v' => '=1+2', 'st' => ['b' => true]]], 'cols' => [],
        ]]]]);

        $response = $this->get("/sheets/{$spreadsheet->id}/export?format=ods")->assertOk()->assertDownload('Plan.ods');

        $sheet = IOFactory::load($response->getFile()->getPathname())->getSheetByNameOrThrow('Q1');
        $this->assertSame('=1+2', $sheet->getCell('A1')->getValue());
        $this->assertTrue($sheet->getStyle('A1')->getFont()->getBold());
    }

    public function test_exporting_needs_access(): void
    {
        $this->post('/sheets')->assertRedirect();
        $spreadsheet = DriveItem::where('type', DriveItemType::Spreadsheet)->sole();

        $this->actingAs(User::factory()->create())->get("/sheets/{$spreadsheet->id}/export")->assertForbidden();
    }
}
