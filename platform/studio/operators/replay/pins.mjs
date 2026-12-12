// Independently retained test commitments from the original synthetic run.
// Never regenerate these from the input during a review.
export function retained(reacquire=false) {
  return {
    history:{
      launchId:'third',snapshotMs:1835535600000,slot:10,
      openingSha256:'16cff8804de3791ebeb225faa98e1d08081fbdcf90037eb419da2142be29065e',
      transcriptSha256:'e6ebd97d00d704c72bd569507dfd50f0d31e0faec02dcff538b51199698e9fc2',
    },
    ownership:{
      cuts:[
        {eventId:'opening',count:2,evidence:'cbed5df2e12439c274a1967b6646ec8bbc5a5fb90ed051f3a9a4ae3887bb982e'},
        {eventId:'reactivated',count:2,evidence:'30392f9a7b07b802e795329dbf76938c8f5a73648dcc71e17d6750d8419c1c5f'},
        {eventId:'offered',count:2,evidence:'fab4add128cd3f0504553d561ad409d83ef8500417137e4e396335104cf6551b'},
        {eventId:'spent',count:2,evidence:'279ac24f9823e1b0eb96f7f2581c7d69ab35e244f838b423ff7947b93f00ad8d'},
        {eventId:'deadline',count:2,evidence:reacquire?
          'ee07a316de653ad91225568740b81e895e43ad51a26fc382d31ed7bfaa8d8239':
          '89a1bf7fdda18b3ccd36e334978a3712433c495c287e2a7e9b0dda1edc42baec'},
      ],
      transcriptSha256:reacquire?
        'c16d5758137150a721da11cbd32828d3e2f0e242c6562f78621162fff9fb4b09':
        '843a0484be1dd817d9d51054d6d9563b2aea7bba678c934a6f8f3fb63a5a3dba',
    },
  };
}
