import {
  RemoteAudioTrack,
  RemoteParticipant,
  RemoteTrackPublication,
  type Room,
  Track,
} from 'livekit-client';
import { describe, expect, it } from 'vitest';
import { type RoomVolumes, applyRoomVolumes } from '@/lib/room-volume';

const plain: RoomVolumes = { people: {}, master: 1, dub: null };

/** A real LiveKit track without the browser media behind it. */
function voice(trackName = '') {
  const track = Object.create(RemoteAudioTrack.prototype) as RemoteAudioTrack;
  Object.assign(track, { attachedElements: [] });
  return { track, trackName };
}

const roomWith = (people: Record<string, ReturnType<typeof voice>[]>) =>
  ({
    remoteParticipants: new Map(
      Object.entries(people).map(([identity, tracks]) => [
        identity,
        { identity, trackPublications: new Map(tracks.map((t, i) => [String(i), t])) },
      ]),
    ),
  }) as unknown as Room;

describe('applyRoomVolumes', () => {
  it('plays everyone at full volume in an ordinary room', () => {
    const ana = voice();
    applyRoomVolumes(roomWith({ ana: [ana] }), plain);
    expect(ana.track.getVolume()).toBe(1);
  });

  it('keeps a chosen volume when someone else joins', () => {
    const ana = voice();
    const bia = voice();
    const volumes = { ...plain, people: { ana: 0.4 } };
    applyRoomVolumes(roomWith({ ana: [ana] }), volumes);
    applyRoomVolumes(roomWith({ ana: [ana], bia: [bia] }), volumes);
    expect([ana.track.getVolume(), bia.track.getVolume()]).toEqual([0.4, 1]);
  });

  it('scales by the studio monitor', () => {
    const ana = voice();
    applyRoomVolumes(roomWith({ ana: [ana] }), { people: { ana: 0.5 }, master: 0.5, dub: null });
    expect(ana.track.getVolume()).toBe(0.25);
  });

  it('replaces the original voices only once the dubbed one exists', () => {
    const ana = voice();
    const english = voice('impa.dub.en');
    const spanish = voice('impa.dub.es');
    const volumes = { ...plain, dub: 'en' };
    applyRoomVolumes(roomWith({ ana: [ana], agent: [spanish] }), volumes);
    expect([ana.track.getVolume(), spanish.track.getVolume()]).toEqual([1, 0]);

    applyRoomVolumes(roomWith({ ana: [ana], agent: [spanish, english] }), volumes);
    expect([ana, spanish, english].map((v) => v.track.getVolume())).toEqual([0, 0, 1]);

    applyRoomVolumes(roomWith({ ana: [ana], agent: [spanish, english] }), plain);
    expect([ana, spanish, english].map((v) => v.track.getVolume())).toEqual([1, 0, 0]);
  });

  // It used to be undone by the volume LiveKit remembers per participant: a voice arrived silent
  // and only became audible when the next person joined.
  it('still holds after LiveKit finishes subscribing to the voice', () => {
    const ana = new RemoteParticipant({} as never, 'PA_ana', 'ana');
    const publication = new RemoteTrackPublication(
      Track.Kind.Audio,
      { sid: 'TR_ana', name: '', source: 2, muted: false } as never,
      true,
    );
    ana.trackPublications.set('TR_ana', publication);
    const room = { remoteParticipants: new Map([['ana', ana]]) } as unknown as Room;
    publication.on('subscribed' as never, (() => applyRoomVolumes(room, plain)) as never);

    const media = Object.assign(new EventTarget(), { kind: 'audio', readyState: 'live', enabled: true });
    const stream = new EventTarget();
    ana.addSubscribedMediaTrack(media as never, 'TR_ana', stream as never, {} as never);
    expect((publication.track as RemoteAudioTrack).getVolume()).toBe(1);
  });
});
