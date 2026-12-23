<?php

namespace Tests\Feature\Slides;

use App\Enums\DriveItemType;
use App\Models\DriveItem;
use App\Models\User;
use App\Support\Slides\PptxImporter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

/** Opening PowerPoint files: what PowerPoint puts where, inherited the way PowerPoint does. */
class PowerPointImportTest extends TestCase
{
    use RefreshDatabase;

    private const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

    private const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

    /** A 1×1 transparent PNG. */
    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

    private static function rels(array $rels): string
    {
        return '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            .implode('', array_map(fn ($id, $rel) => '<Relationship Id="'.$id.'" Type="'.self::REL.$rel[0].'" Target="'.$rel[1].'"'.(($rel[2] ?? false) ? ' TargetMode="External"' : '').'/>', array_keys($rels), $rels))
            .'</Relationships>';
    }

    private static function xfrm(int $x, int $y, int $cx, int $cy, string $extra = ''): string
    {
        return "<a:xfrm{$extra}><a:off x=\"{$x}\" y=\"{$y}\"/><a:ext cx=\"{$cx}\" cy=\"{$cy}\"/></a:xfrm>";
    }

    /** A small deck like PowerPoint writes: 16:9 (12192000 × 6858000 EMU), a master with styles, a layout, two slides. */
    private function deck(): string
    {
        $path = tempnam(sys_get_temp_dir(), 'deck').'.pptx';
        $zip = new ZipArchive;
        $zip->open($path, ZipArchive::CREATE);
        $zip->addFromString('ppt/presentation.xml', '<?xml version="1.0"?><p:presentation '.self::NS.'><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>');
        $zip->addFromString('ppt/_rels/presentation.xml.rels', self::rels(['rId2' => ['slide', 'slides/slide1.xml'], 'rId3' => ['slide', 'slides/slide2.xml']]));
        $zip->addFromString('ppt/theme/theme1.xml', '<?xml version="1.0"?><a:theme '.self::NS.'><a:themeElements><a:clrScheme name="x"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme><a:fontScheme name="x"><a:majorFont><a:latin typeface="Georgia"/></a:majorFont><a:minorFont><a:latin typeface="Verdana"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>');
        $zip->addFromString('ppt/slideMasters/slideMaster1.xml', '<?xml version="1.0"?><p:sldMaster '.self::NS.'><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></p:bgPr></p:bg><p:spTree>'
            .'<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>'.self::xfrm(838200, 365125, 10515600, 1325563).'</p:spPr></p:sp>'
            .'<p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>'.self::xfrm(838200, 1825625, 10515600, 4351338).'</p:spPr></p:sp>'
            .'</p:spTree></p:cSld><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="4400"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle>'
            .'<p:bodyStyle><a:lvl1pPr><a:buChar char="•"/><a:defRPr sz="2800"/></a:lvl1pPr><a:lvl2pPr><a:buChar char="–"/><a:defRPr sz="2400"/></a:lvl2pPr></p:bodyStyle></p:txStyles></p:sldMaster>');
        $zip->addFromString('ppt/slideMasters/_rels/slideMaster1.xml.rels', self::rels(['rId1' => ['theme', '../theme/theme1.xml']]));
        $zip->addFromString('ppt/slideLayouts/slideLayout1.xml', '<?xml version="1.0"?><p:sldLayout '.self::NS.'><p:cSld><p:spTree>'
            .'<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>'
            .'<p:sp><p:nvSpPr><p:cNvPr id="3" name="Content"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr>'.self::xfrm(838200, 2000000, 5000000, 4000000).'</p:spPr></p:sp>'
            .'</p:spTree></p:cSld></p:sldLayout>');
        $zip->addFromString('ppt/slideLayouts/_rels/slideLayout1.xml.rels', self::rels(['rId1' => ['slideMaster', '../slideMasters/slideMaster1.xml']]));

        // Slide 1: placeholders without positions of their own, bullets from the master, a link, a group with a star, a picture.
        $zip->addFromString('ppt/slides/slide1.xml', '<?xml version="1.0"?><p:sld '.self::NS.'><p:cSld><p:spTree>'
            .'<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="en" b="1"/><a:t>Quarterly review</a:t></a:r></a:p></p:txBody></p:sp>'
            .'<p:sp><p:nvSpPr><p:cNvPr id="3" name="Content 2"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>'
            .'<a:p><a:r><a:rPr lang="en"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill></a:rPr><a:t>Revenue up</a:t></a:r></a:p>'
            .'<a:p><a:pPr lvl="1"/><a:r><a:rPr lang="en"><a:hlinkClick r:id="rId9"/></a:rPr><a:t>See the report</a:t></a:r></a:p>'
            .'<a:p><a:pPr><a:buNone/></a:pPr><a:r><a:rPr lang="en" sz="1200" i="1"/><a:t>Source: finance</a:t></a:r></a:p></p:txBody></p:sp>'
            .'<p:grpSp><p:nvGrpSpPr><p:cNvPr id="4" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>'
            .'<a:xfrm><a:off x="6096000" y="3429000"/><a:ext cx="2000000" cy="2000000"/><a:chOff x="0" y="0"/><a:chExt cx="1000000" cy="1000000"/></a:xfrm></p:grpSpPr>'
            .'<p:sp><p:nvSpPr><p:cNvPr id="5" name="Star"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>'.self::xfrm(0, 0, 500000, 500000, ' rot="1800000"').'<a:prstGeom prst="star5"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent1"/></a:solidFill><a:ln w="12700"><a:noFill/></a:ln></p:spPr>'
            .'<p:txBody><a:bodyPr anchor="ctr"/><a:p><a:r><a:rPr lang="en"/><a:t>New</a:t></a:r></a:p></p:txBody></p:sp></p:grpSp>'
            .'<p:pic><p:nvPicPr><p:cNvPr id="6" name="Picture" descr="Logo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId5"/></p:blipFill><p:spPr>'.self::xfrm(0, 0, 1219200, 685800).'</p:spPr></p:pic>'
            .'<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="7" name="Arrow"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>'.self::xfrm(1219200, 6000000, 2438400, 500000, ' flipV="1"').'<a:prstGeom prst="straightConnector1"/><a:ln w="25400"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:tailEnd type="triangle"/></a:ln></p:spPr></p:cxnSp>'
            .'<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="8" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr></p:graphicFrame>'
            .'</p:spTree></p:cSld></p:sld>');
        $zip->addFromString('ppt/slides/_rels/slide1.xml.rels', self::rels([
            'rId1' => ['slideLayout', '../slideLayouts/slideLayout1.xml'],
            'rId2' => ['notesSlide', '../notesSlides/notesSlide1.xml'],
            'rId5' => ['image', '../media/image1.png'],
            'rId9' => ['hyperlink', 'https://example.com/report', true],
        ]));
        $zip->addFromString('ppt/media/image1.png', base64_decode(self::PNG));
        $zip->addFromString('ppt/notesSlides/notesSlide1.xml', '<?xml version="1.0"?><p:notes '.self::NS.'><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>Thank the team</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>');

        // Slide 2: skipped, with its own background and a JavaScript link that must not come along.
        $zip->addFromString('ppt/slides/slide2.xml', '<?xml version="1.0"?><p:sld '.self::NS.' show="0"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="1F2937"/></a:solidFill></p:bgPr></p:bg><p:spTree>'
            .'<p:sp><p:nvSpPr><p:cNvPr id="2" name="TextBox"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>'.self::xfrm(609600, 609600, 6096000, 914400).'</p:spPr><p:txBody><a:bodyPr/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="en"><a:hlinkClick r:id="rId3"/><a:latin typeface="Comic Sans MS"/></a:rPr><a:t>Click me</a:t></a:r></a:p></p:txBody></p:sp>'
            .'</p:spTree></p:cSld></p:sld>');
        $zip->addFromString('ppt/slides/_rels/slide2.xml.rels', self::rels(['rId1' => ['slideLayout', '../slideLayouts/slideLayout1.xml'], 'rId3' => ['hyperlink', 'javascript:alert(1)', true]]));
        $zip->close();

        return $path;
    }

    public function test_a_powerpoint_deck_becomes_slides_with_inherited_places_styles_and_bullets(): void
    {
        $stored = [];
        $result = (new PptxImporter)->import($this->deck(), function (string $name, string $bytes, string $mime) use (&$stored) {
            $stored[] = [$name, strlen($bytes), $mime];

            return '/drive/items/image/download?inline=1';
        });
        [$first, $second] = $result['content']['slides'];
        [$title, $body, $star, $picture, $arrow] = $first['elements'];

        // 16:9 at 12192000 EMU wide: 960 / 12192000 = 1/12700, so one point = one 960th of the slide… scaled by 0.75 into our points.
        $this->assertSame(['title', 66.0, 29.0, 828.0, 104.0], [$title['role'], $title['x'], $title['y'], $title['w'], $title['h']], 'the title takes the master’s place');
        $this->assertSame(['left', 33.0, '#000000', 'Georgia'], [$title['text']['align'], $title['text']['size'], $title['text']['color'], $title['text']['font']]);
        $this->assertSame([['type' => 'bold']], $title['doc']['content'][0]['content'][0]['marks']);
        $this->assertSame(['body', 66.0, 157.0, 394.0], [$body['role'], $body['x'], $body['y'], $body['w']], 'the body takes the layout’s place, matched by index');

        [$list, $source] = $body['doc']['content'];
        $this->assertSame('bulletList', $list['type']);
        $this->assertSame('Revenue up', $list['content'][0]['content'][0]['content'][0]['text']);
        $this->assertSame(['color' => '#c00000'], $list['content'][0]['content'][0]['content'][0]['marks'][0]['attrs']);
        $nested = $list['content'][0]['content'][1];
        $this->assertSame(['bulletList', 'https://example.com/report'], [$nested['type'], $nested['content'][0]['content'][0]['content'][0]['marks'][0]['attrs']['href']]);
        $this->assertSame(['paragraph', [['type' => 'italic'], ['type' => 'textStyle', 'attrs' => ['fontSize' => '9pt']]]], [$source['type'], $source['content'][0]['marks']]);

        $this->assertSame(['shape', 'star', 480.0, 270.0, 79.0, 79.0, 30.0, '#4472c4', 'middle'], [$star['kind'], $star['shape'], $star['x'], $star['y'], $star['w'], $star['h'], $star['rot'], $star['fill'], $star['text']['valign']], 'groups are flattened');
        $this->assertArrayNotHasKey('stroke', $star);
        $this->assertSame(['image', '/drive/items/image/download?inline=1', 'Logo', 96.0, 54.0], [$picture['kind'], $picture['src'], $picture['alt'], $picture['w'], $picture['h']]);
        $this->assertSame([['image1.png', 70, 'image/png']], $stored);
        $this->assertSame(['line', 96.0, 511.0, 192.0, -39.0, false, true], [$arrow['kind'], $arrow['x'], $arrow['y'], $arrow['w'], $arrow['h'], $arrow['arrowStart'], $arrow['arrowEnd']], 'flipped lines run the right way');
        $this->assertSame('Thank the team', $first['notes']['content'][0]['content'][0]['text']);
        $this->assertSame(['#ffffff', false], [$first['background'], $first['hidden']]);
        $this->assertSame(1, $result['skipped'], 'the table');

        $this->assertSame(['#1f2937', true], [$second['background'], $second['hidden']]);
        $run = $second['elements'][0]['doc']['content'][0];
        $this->assertSame(['textAlign' => 'center'], $run['attrs']);
        $this->assertSame([['type' => 'textStyle', 'attrs' => ['fontFamily' => 'Comic Sans MS']]], $run['content'][0]['marks'], 'no javascript: link');
    }

    public function test_opening_a_pptx_from_drive_makes_a_presentation_next_to_it_once(): void
    {
        Storage::fake(config('drive.disk'));
        $user = User::factory()->create();
        $this->actingAs($user);
        $folder = DriveItem::factory()->folder()->for($user, 'owner')->create();
        $file = DriveItem::factory()->for($user, 'owner')->create(['name' => 'Review.pptx', 'parent_id' => $folder->id, 'size' => filesize($this->deck())]);
        Storage::disk($file->disk)->put($file->path, file_get_contents($this->deck()));

        $this->post("/slides/import/{$file->id}")->assertRedirect()->assertSessionHas('notice');
        $presentation = DriveItem::where('type', DriveItemType::Presentation)->sole();
        $this->assertSame(['Review', $folder->id, $file->id], [$presentation->name, $presentation->parent_id, $presentation->source_id]);
        $this->assertCount(2, $presentation->document->content['slides']);
        $image = DriveItem::where('parent_id', $presentation->id)->sole();
        $this->assertTrue($image->attachment);
        $this->get($presentation->document->content['slides'][0]['elements'][3]['src'])->assertOk();

        $this->post("/slides/import/{$file->id}")->assertRedirect("/slides/{$presentation->id}");
        $this->assertSame(1, DriveItem::where('type', DriveItemType::Presentation)->count());

        $other = DriveItem::factory()->for($user, 'owner')->create(['name' => 'notes.txt']);
        $this->post("/slides/import/{$other->id}")->assertNotFound();
        $broken = DriveItem::factory()->for($user, 'owner')->create(['name' => 'broken.pptx']);
        Storage::disk($broken->disk)->put($broken->path, 'not a zip');
        $this->post("/slides/import/{$broken->id}")->assertRedirect()->assertSessionHas('notice', '“broken.pptx” could not be read as a presentation.');
        $this->assertSame(1, DriveItem::where('type', DriveItemType::Presentation)->count());
    }
}
