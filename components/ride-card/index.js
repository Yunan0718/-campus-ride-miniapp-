Component({
  properties: {
    item: {
      type: Object,
      value: {}
    }
  },
  methods: {
    onTap() {
      const id = this.data.item.id;
      if (!id) return;
      this.triggerEvent("select", { id });
    }
  }
});
