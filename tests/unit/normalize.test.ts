import { describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { normalizeManifest } from '../../src/iiif/normalize';

const cookbookFixture = async (name: string): Promise<Record<string, unknown>> =>
  JSON.parse(await readFile(new URL(`tests/fixtures/cookbook/${name}`, `file://${process.cwd()}/`), 'utf8')) as Record<string, unknown>;

describe('normalizeManifest', () => {
  it('normalizes Presentation 3 AV resources, ranges, transcripts, and downloads', async () => {
    const manifest = await normalizeManifest({
      '@context': 'http://iiif.io/api/presentation/3/context.json',
      id: 'https://example.org/manifest/3',
      type: 'Manifest',
      label: { en: ['Example video'] },
      behavior: ['auto-advance'],
      start: { type: 'SpecificResource', source: 'https://example.org/canvas/1', selector: { type: 'PointSelector', t: 4 } },
      rendering: [{ id: 'https://example.org/file.pdf', type: 'Text', format: 'application/pdf', label: { en: ['Programme'] } }],
      items: [{
        id: 'https://example.org/canvas/1',
        type: 'Canvas',
        label: { en: ['Part one'] },
        duration: 60,
        width: 1280,
        height: 720,
        items: [{
          id: 'https://example.org/page/painting',
          type: 'AnnotationPage',
          items: [{
            id: 'https://example.org/painting/1',
            type: 'Annotation',
            motivation: 'painting',
            body: {
              type: 'Choice',
              items: [
                { id: 'https://example.org/video.m3u8#t=1,40', type: 'Video', format: 'application/vnd.apple.mpegurl', label: { en: ['HLS'] } },
                { id: 'https://example.org/video.mp4', type: 'Video', format: 'video/mp4', label: { en: ['MP4'] } },
              ],
            },
            target: 'https://example.org/canvas/1#t=2,50',
          }],
        }],
        annotations: [{
          id: 'https://example.org/page/transcript',
          type: 'AnnotationPage',
          items: [{
            id: 'https://example.org/transcript/1',
            type: 'Annotation',
            motivation: 'supplementing',
            body: { type: 'TextualBody', value: 'Hello world', purpose: ['supplementing'] },
            target: 'https://example.org/canvas/1#t=5,8',
          }, {
            id: 'https://example.org/transcript/2',
            type: 'Annotation',
            motivation: 'supplementing',
            body: { type: 'TextualBody', value: 'Next cue', purpose: ['supplementing'] },
            target: 'https://example.org/canvas/1#t=8,12',
          }],
        }],
      }],
      structures: [{
        id: 'https://example.org/range/1',
        type: 'Range',
        label: { en: ['Introduction'] },
        items: ['https://example.org/canvas/1#t=2,12'],
      }],
    });

    expect(manifest.version).toBe(3);
    expect(manifest.start).toEqual({ canvasId: 'https://example.org/canvas/1', time: 4 });
    expect(manifest.canvases[0]?.sources).toHaveLength(2);
    expect(manifest.canvases[0]?.sources[0]).toMatchObject({
      src: 'https://example.org/video.m3u8',
      isHls: true,
      segment: { start: 1, end: 40 },
      canvasTarget: { start: 2, end: 50 },
    });
    expect(manifest.canvases[0]?.transcripts[0]?.cues?.[0]).toMatchObject({ text: 'Hello world', start: 5, end: 8 });
    expect(manifest.canvases[0]?.transcripts).toHaveLength(1);
    expect(manifest.canvases[0]?.transcripts[0]?.cues?.[1]).toMatchObject({ text: 'Next cue', start: 8, end: 12 });
    expect(manifest.chapters[0]).toMatchObject({ label: 'Introduction', canvasId: 'https://example.org/canvas/1', time: { start: 2, end: 12 } });
    expect(manifest.rendering[0]?.label).toBe('Programme');
  });

  it('normalizes Presentation 2 sequences and external annotation lists', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      '@id': 'https://example.org/list/1',
      '@type': 'sc:AnnotationList',
      resources: [{
        '@id': 'https://example.org/transcript/annotation',
        '@type': 'oa:Annotation',
        motivation: 'supplementing',
        resource: { '@id': 'https://example.org/transcript.vtt', '@type': 'dctypes:Text', format: 'text/vtt', label: 'Captions' },
        on: 'https://example.org/canvas/2#t=0,10',
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const manifest = await normalizeManifest({
      '@context': 'http://iiif.io/api/presentation/2/context.json',
      '@id': 'https://example.org/manifest/2',
      '@type': 'sc:Manifest',
      label: 'Version two audio',
      sequences: [{
        '@type': 'sc:Sequence',
        startCanvas: 'https://example.org/canvas/2',
        canvases: [{
          '@id': 'https://example.org/canvas/2',
          '@type': 'sc:Canvas',
          label: 'Audio canvas',
          duration: 45,
          images: [{
            '@id': 'https://example.org/painting/audio',
            '@type': 'oa:Annotation',
            resource: { '@id': 'https://example.org/audio.mp3', '@type': 'dctypes:Sound', format: 'audio/mpeg' },
            on: 'https://example.org/canvas/2',
          }],
          otherContent: [{ '@id': 'https://example.org/list/1', '@type': 'sc:AnnotationList' }],
        }],
      }],
    }, { fetch: fetcher });

    expect(manifest.version).toBe(2);
    expect(manifest.start).toEqual({ canvasId: 'https://example.org/canvas/2' });
    expect(manifest.canvases[0]?.sources[0]).toMatchObject({ kind: 'audio', src: 'https://example.org/audio.mp3' });
    expect(manifest.canvases[0]?.tracks[0]).toMatchObject({ kind: 'captions', src: 'https://example.org/transcript.vtt' });
    expect(fetcher).toHaveBeenCalledWith('https://example.org/list/1', undefined);
  });

  describe('transcript lines and annotations', () => {
    const transcriptPage = {
      id: 'https://example.org/page/transcript',
      type: 'AnnotationPage',
      label: { en: ['Transcript'] },
      items: [
        {
          id: 'https://example.org/transcript/1',
          type: 'Annotation',
          motivation: 'supplementing',
          body: { type: 'TextualBody', value: 'First line', format: 'text/plain' },
          target: 'https://example.org/canvas/1#t=0,4',
        },
        {
          id: 'https://example.org/transcript/2',
          type: 'Annotation',
          motivation: ['transcribing'],
          body: { type: 'TextualBody', value: 'Second line', format: 'text/plain' },
          target: 'https://example.org/canvas/1#t=4,9',
        },
      ],
    };
    const commentPage = {
      id: 'https://example.org/page/comments',
      type: 'AnnotationPage',
      items: [
        {
          id: 'https://example.org/comment/1',
          type: 'Annotation',
          motivation: 'tagging',
          body: { type: 'TextualBody', value: 'chorus', purpose: 'tagging' },
          target: 'https://example.org/canvas/1#t=10,20',
        },
        {
          id: 'https://example.org/comment/2',
          type: 'Annotation',
          motivation: 'linking',
          body: { type: 'TextualBody', value: 'See the score' },
          target: 'https://example.org/canvas/1#t=30',
        },
      ],
    };
    const manifestWith = (annotations: unknown[]) => ({
      id: 'https://example.org/manifest/transcript',
      type: 'Manifest',
      label: { en: ['Transcript test'] },
      items: [{
        id: 'https://example.org/canvas/1',
        type: 'Canvas',
        duration: 60,
        items: [{
          id: 'https://example.org/page/painting',
          type: 'AnnotationPage',
          items: [{
            id: 'https://example.org/painting/1',
            type: 'Annotation',
            motivation: 'painting',
            body: { id: 'https://example.org/audio.mp3', type: 'Sound', format: 'audio/mpeg' },
            target: 'https://example.org/canvas/1',
          }],
        }],
        annotations,
      }],
    });
    const pageFetcher = () => vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const page = [transcriptPage, commentPage].find((candidate) => candidate.id === String(input));
      return page
        ? new Response(JSON.stringify(page), { status: 200, headers: { 'Content-Type': 'application/json' } })
        : new Response('', { status: 404 });
    });
    const expectSeparated = (canvas: Awaited<ReturnType<typeof normalizeManifest>>['canvases'][number] | undefined) => {
      const transcript = canvas?.transcripts.find((entry) => entry.id === 'https://example.org/page/transcript/inline-transcript');
      expect(transcript?.cues?.map((cue) => cue.text)).toEqual(['First line', 'Second line']);
      expect(canvas?.annotations.map((annotation) => annotation.id)).toEqual([
        'https://example.org/comment/1',
        'https://example.org/comment/2',
      ]);
      expect(canvas?.annotations[0]).toMatchObject({ motivation: ['tagging'], tags: ['chorus'], time: { start: 10, end: 20 } });
    };

    it('gives cues and no annotations for an embedded transcript page', async () => {
      const manifest = await normalizeManifest(manifestWith([transcriptPage]));
      expect(manifest.canvases[0]?.transcripts[0]?.cues).toHaveLength(2);
      expect(manifest.canvases[0]?.annotations).toEqual([]);
    });

    it('gives cues and no annotations for a transcript page fetched by reference', async () => {
      const fetch = pageFetcher();
      const manifest = await normalizeManifest(manifestWith([{ id: transcriptPage.id, type: 'AnnotationPage' }]), { fetch });
      expect(fetch).toHaveBeenCalledWith(transcriptPage.id, undefined);
      expect(manifest.canvases[0]?.transcripts[0]?.cues).toHaveLength(2);
      expect(manifest.canvases[0]?.annotations).toEqual([]);
    });

    it('keeps tagging and linking items as annotations in embedded pages', async () => {
      const manifest = await normalizeManifest(manifestWith([transcriptPage, commentPage]));
      expectSeparated(manifest.canvases[0]);
    });

    it('keeps tagging and linking items as annotations in pages fetched by reference', async () => {
      const manifest = await normalizeManifest(manifestWith([
        { id: transcriptPage.id, type: 'AnnotationPage' },
        { id: commentPage.id, type: 'AnnotationPage' },
      ]), { fetch: pageFetcher() });
      expectSeparated(manifest.canvases[0]);
    });

    it('deduplicates a transcript exposed via supplementing VTT, canvas rendering, and external cue page', async () => {
      const sharedLabel = { en: ['English transcript (machine generated, unreviewed)'] };
      const vttUrl = 'https://example.org/transcript-en.vtt';
      const externalCuePage = {
        id: 'https://example.org/transcript-en-annotations.json',
        type: 'AnnotationPage',
        label: sharedLabel,
        items: [
          {
            id: 'https://example.org/cue/1',
            type: 'Annotation',
            motivation: 'supplementing',
            body: { type: 'TextualBody', value: 'First line', format: 'text/plain', language: 'en' },
            target: 'https://example.org/canvas/1#t=0,4',
          },
        ],
      };
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify(externalCuePage), { status: 200, headers: { 'Content-Type': 'application/json' } }),
      );
      const manifest = await normalizeManifest({
        id: 'https://example.org/manifest/dedupe',
        type: 'Manifest',
        label: { en: ['Dedupe test'] },
        items: [{
          id: 'https://example.org/canvas/1',
          type: 'Canvas',
          duration: 60,
          items: [{
            id: 'https://example.org/page/painting',
            type: 'AnnotationPage',
            items: [{
              id: 'https://example.org/painting/1',
              type: 'Annotation',
              motivation: 'painting',
              body: { id: 'https://example.org/audio.mp3', type: 'Sound', format: 'audio/mpeg' },
              target: 'https://example.org/canvas/1',
            }],
          }],
          rendering: [{
            id: vttUrl,
            type: 'Text',
            format: 'text/vtt',
            language: 'en',
            label: sharedLabel,
          }],
          annotations: [
            {
              id: 'https://example.org/page/captions',
              type: 'AnnotationPage',
              items: [{
                id: 'https://example.org/annotation/captions',
                type: 'Annotation',
                motivation: 'supplementing',
                body: { id: vttUrl, type: 'Text', format: 'text/vtt', language: 'en', label: sharedLabel },
                target: 'https://example.org/canvas/1',
              }],
            },
            { id: externalCuePage.id, type: 'AnnotationPage', label: sharedLabel },
          ],
        }],
      }, { fetch: fetcher });

      expect(manifest.canvases[0]?.transcripts).toHaveLength(1);
      expect(manifest.canvases[0]?.transcripts[0]).toMatchObject({
        src: vttUrl,
        format: 'text/vtt',
        language: 'en',
        label: 'English transcript (machine generated, unreviewed)',
      });
    });

    it('keeps distinct transcripts in different languages', async () => {
      const manifest = await normalizeManifest({
        id: 'https://example.org/manifest/multilang',
        type: 'Manifest',
        label: { en: ['Multilingual test'] },
        items: [{
          id: 'https://example.org/canvas/1',
          type: 'Canvas',
          duration: 60,
          items: [{
            id: 'https://example.org/page/painting',
            type: 'AnnotationPage',
            items: [{
              id: 'https://example.org/painting/1',
              type: 'Annotation',
              motivation: 'painting',
              body: { id: 'https://example.org/audio.mp3', type: 'Sound', format: 'audio/mpeg' },
              target: 'https://example.org/canvas/1',
            }],
          }],
          annotations: [{
            id: 'https://example.org/page/captions',
            type: 'AnnotationPage',
            items: [
              {
                id: 'https://example.org/annotation/en',
                type: 'Annotation',
                motivation: 'supplementing',
                body: { id: 'https://example.org/en.vtt', type: 'Text', format: 'text/vtt', language: 'en', label: { en: ['English'] } },
                target: 'https://example.org/canvas/1',
              },
              {
                id: 'https://example.org/annotation/cy',
                type: 'Annotation',
                motivation: 'supplementing',
                body: { id: 'https://example.org/cy.vtt', type: 'Text', format: 'text/vtt', language: 'cy', label: { en: ['Welsh'] } },
                target: 'https://example.org/canvas/1',
              },
            ],
          }],
        }],
      });

      expect(manifest.canvases[0]?.transcripts).toHaveLength(2);
      expect(manifest.canvases[0]?.transcripts.map((t) => t.language)).toEqual(['en', 'cy']);
    });

    it('loads manifest-level external annotation pages and routes annotations to target canvases', async () => {
      const manifestAnnotationsPage = {
        id: 'https://example.org/manifest/av/annotations',
        type: 'AnnotationPage',
        items: [
          {
            id: 'https://example.org/annotation/canvas-2-note',
            type: 'Annotation',
            motivation: 'commenting',
            label: { en: ['Chorus entry'] },
            body: { type: 'TextualBody', value: 'Strings enter here', format: 'text/plain', language: 'en' },
            target: {
              type: 'SpecificResource',
              source: { id: 'https://example.org/canvas/2', type: 'Canvas' },
              selector: { type: 'FragmentSelector', conformsTo: 'http://www.w3.org/TR/media-frags/', value: 't=12,24' },
            },
          },
          {
            id: 'https://example.org/annotation/whole-manifest',
            type: 'Annotation',
            motivation: 'commenting',
            body: { type: 'TextualBody', value: 'Recorded live in Cardiff', format: 'text/plain', language: 'en' },
            target: 'https://example.org/manifest/av',
          },
        ],
      };
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify(manifestAnnotationsPage), { status: 200, headers: { 'Content-Type': 'application/json' } }),
      );

      const manifest = await normalizeManifest({
        id: 'https://example.org/manifest/av',
        type: 'Manifest',
        label: { en: ['Two-part recording'] },
        items: [
          {
            id: 'https://example.org/canvas/1',
            type: 'Canvas',
            duration: 60,
            items: [{
              id: 'https://example.org/canvas/1/page',
              type: 'AnnotationPage',
              items: [{
                id: 'https://example.org/canvas/1/painting',
                type: 'Annotation',
                motivation: 'painting',
                body: { id: 'https://example.org/part1.mp4', type: 'Video', format: 'video/mp4' },
                target: 'https://example.org/canvas/1',
              }],
            }],
          },
          {
            id: 'https://example.org/canvas/2',
            type: 'Canvas',
            duration: 90,
            items: [{
              id: 'https://example.org/canvas/2/page',
              type: 'AnnotationPage',
              items: [{
                id: 'https://example.org/canvas/2/painting',
                type: 'Annotation',
                motivation: 'painting',
                body: { id: 'https://example.org/part2.mp4', type: 'Video', format: 'video/mp4' },
                target: 'https://example.org/canvas/2',
              }],
            }],
          },
        ],
        annotations: [
          { id: manifestAnnotationsPage.id, type: 'AnnotationPage' },
        ],
      }, { fetch: fetcher });

      expect(fetcher).toHaveBeenCalledWith(manifestAnnotationsPage.id, undefined);
      expect(manifest.canvases[0]?.annotations).toEqual([
        expect.objectContaining({
          id: 'https://example.org/annotation/whole-manifest',
          canvasId: 'https://example.org/canvas/1',
          text: 'Recorded live in Cardiff',
        }),
      ]);
      expect(manifest.canvases[1]?.annotations).toEqual([
        expect.objectContaining({
          id: 'https://example.org/annotation/canvas-2-note',
          canvasId: 'https://example.org/canvas/2',
          label: 'Chorus entry',
          text: 'Strings enter here',
          time: { start: 12, end: 24 },
        }),
      ]);
    });

    it('accepts language arrays on rendering and supplementing transcript resources', async () => {
      const manifest = await normalizeManifest({
        id: 'https://example.org/manifest/lang-array',
        type: 'Manifest',
        label: { en: ['Language array test'] },
        items: [{
          id: 'https://example.org/canvas/1',
          type: 'Canvas',
          duration: 60,
          items: [{
            id: 'https://example.org/page/painting',
            type: 'AnnotationPage',
            items: [{
              id: 'https://example.org/painting/1',
              type: 'Annotation',
              motivation: 'painting',
              body: { id: 'https://example.org/video.mp4', type: 'Video', format: 'video/mp4' },
              target: 'https://example.org/canvas/1',
            }],
          }],
          rendering: [{
            id: 'https://example.org/transcript.vtt',
            type: 'Text',
            format: 'text/vtt',
            language: ['cy'],
            label: { en: ['Welsh transcript'] },
          }],
          annotations: [{
            id: 'https://example.org/page/captions',
            type: 'AnnotationPage',
            items: [{
              id: 'https://example.org/annotation/captions',
              type: 'Annotation',
              motivation: 'supplementing',
              body: {
                id: 'https://example.org/transcript.vtt',
                type: 'Text',
                format: 'text/vtt',
                language: ['cy'],
                label: { en: ['Welsh transcript'] },
              },
              target: 'https://example.org/canvas/1',
            }],
          }],
        }],
      });

      expect(manifest.canvases[0]?.transcripts).toHaveLength(1);
      expect(manifest.canvases[0]?.transcripts[0]?.language).toBe('cy');
      expect(manifest.canvases[0]?.tracks[0]?.language).toBe('cy');
    });
  });

  it('rejects resources that are not manifests', async () => {
    await expect(normalizeManifest({ id: 'x', type: 'Collection', items: [] })).rejects.toThrow('Expected a IIIF Manifest');
  });

  it('uses translated strings for generated fallback labels', async () => {
    const manifest = await normalizeManifest({
      id: 'https://example.org/translated',
      type: 'Manifest',
      items: [{
        id: 'https://example.org/canvas/unlabelled',
        type: 'Canvas',
        items: [{
          type: 'AnnotationPage',
          items: [{
            type: 'Annotation',
            motivation: 'painting',
            body: { id: 'https://example.org/video.mp4', type: 'Video' },
            target: 'https://example.org/canvas/unlabelled',
          }],
        }],
      }],
      structures: [{
        id: 'https://example.org/range/unlabelled',
        type: 'Range',
        items: ['https://example.org/canvas/unlabelled'],
      }],
    }, {
      strings: {
        untitledManifest: 'Maniffest heb deitl',
        sectionNumber: 'Adran {number}',
        chapterNumber: 'Pennod {number}',
        autoSource: 'Awtomatig',
      },
    });

    expect(manifest.label).toBe('Maniffest heb deitl');
    expect(manifest.canvases[0]?.label).toBe('Adran 1');
    expect(manifest.canvases[0]?.sources[0]?.label).toBe('Awtomatig');
    expect(manifest.chapters[0]?.label).toBe('Pennod 1');
  });

  it('does not classify Cookbook 0004\'s PNG in a video directory as AV', async () => {
    const fixture = await cookbookFixture('0004-canvas-size.json');
    const manifest = await normalizeManifest(fixture);

    expect(manifest.canvases[0]?.sources).toEqual([]);
    expect(JSON.stringify(fixture)).toContain('act1-thumbnail.png');
  });

  it('normalizes Cookbook 0013 video and placeholder Canvas poster', async () => {
    const manifest = await normalizeManifest(await cookbookFixture('0013-placeholder-canvas.json'));

    expect(manifest.canvases[0]?.sources[0]).toMatchObject({ kind: 'video', format: 'video/mp4' });
    expect(manifest.canvases[0]?.poster).toBe('https://fixtures.iiif.io/video/indiana/donizetti-elixir/act1-thumbnail.png');
  });

  it('preserves and exposes Cookbook 0017\'s text rendering as a transcript', async () => {
    const manifest = await normalizeManifest(await cookbookFixture('0017-transcription-av.json'));
    const canvas = manifest.canvases[0];

    expect(canvas?.sources[0]).toMatchObject({ kind: 'video', format: 'video/mp4' });
    expect(canvas?.rendering[0]).toMatchObject({ format: 'text/plain' });
    expect(canvas?.transcripts[0]).toMatchObject({
      src: 'https://fixtures.iiif.io/video/indiana/volleyball/volleyball.txt',
      format: 'text/plain',
      label: 'Transcript',
    });
  });

  it('normalizes Cookbook 0026 video and nested temporal chapters', async () => {
    const manifest = await normalizeManifest(await cookbookFixture('0026-toc-opera.json'));
    const firstTemporalChapter = manifest.chapters[0]?.children[0]?.children[0];

    expect(manifest.canvases[0]?.sources[0]).toMatchObject({ kind: 'video', format: 'video/mp4' });
    expect(firstTemporalChapter).toMatchObject({
      canvasId: 'https://iiif.io/api/cookbook/recipe/0026-toc-opera/canvas/1',
      time: { start: 0, end: 302.05 },
    });
  });
});
