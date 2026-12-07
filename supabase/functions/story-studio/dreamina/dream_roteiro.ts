export const sceneSchema = {type:"object",properties:{
        title:{type:"string"},setting:{type:"string"},action:{type:"string"},
        characters:{type:"array",items:{type:"string"},minItems:1,maxItems:3},
        dialogue:{type:"array",items:{type:"object",properties:{speaker:{type:"string"},text:{type:"string"}},required:["speaker","text"]},maxItems:2},
        transition:{type:"string"},
      },required:["title","setting","action","characters","dialogue","transition"]};
